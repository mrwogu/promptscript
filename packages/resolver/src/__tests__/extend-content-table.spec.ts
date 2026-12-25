/**
 * The content of a skill for each kind of base, form of the change, way the change reaches the
 * entry file and kind of parameter.
 */
import type { ObjectContent, Value } from '@promptscript/core';
import { describe, expect, it } from 'vitest';
import { useDiskProject } from './disk-project.js';

type Base = 'no SKILL.md' | 'own SKILL.md' | 'inherited SKILL.md' | 'registry layer';
type Form = 'block' | 'path' | '@override' | 'two appends';
type Way = 'same file' | '@inherit' | '@use' | 'alias';
type Params = 'none' | 'template' | 'skill params';

const BASES: Base[] = ['no SKILL.md', 'own SKILL.md', 'inherited SKILL.md', 'registry layer'];
const FORMS: Form[] = ['block', 'path', '@override', 'two appends'];
const WAYS: Way[] = ['same file', '@inherit', '@use', 'alias'];
const PARAMS: Params[] = ['none', 'template', 'skill params'];

/** A file of an entry has no template parameters of its own. */
const CELLS = BASES.flatMap((base) =>
  FORMS.flatMap((form) =>
    WAYS.flatMap((way) =>
      PARAMS.filter((params) => way !== 'same file' || params !== 'template').map(
        (params) => [base, form, way, params] as const
      )
    )
  )
);

const META = '@meta { id: "p" syntax: "1.6.0" }\n';
const DECLARED = '@skills { demo: { description: "d" content: """Declared""" } }\n';

function statements(form: Form, suffix: string): string {
  const text = (word: string): string => `"""${word}${suffix}"""`;
  if (form === 'block') return `@extend skills.demo { content: ${text('New')} }\n`;
  if (form === 'path') return `@extend skills.demo.content { ${text('New')} }\n`;
  if (form === '@override') return `@override skills.demo.content { ${text('New')} }\n`;
  return (
    `@extend skills.demo.content { ${text('One')} }\n` +
    `@extend skills.demo.content { ${text('Two')} }\n`
  );
}

function expected(base: Base, form: Form, way: Way, params: Params): string {
  const suffix = params === 'template' ? ' bob' : '';
  if (form === 'block' || form === '@override') return `New${suffix}`;
  // A @use keeps the skill folders of the entry, so the one of the other project is not read
  const unseen =
    base === 'no SKILL.md' ||
    (base === 'inherited SKILL.md' && (way === '@use' || way === 'alias'));
  const body = params === 'skill params' ? 'Body go' : 'Body';
  const appended = form === 'path' ? [`New${suffix}`] : [`One${suffix}`, `Two${suffix}`];
  return [unseen ? 'Declared' : body, ...appended].join('\n\n');
}

describe('the content of a changed skill', () => {
  const project = useDiskProject();

  async function write(base: Base, form: Form, way: Way, params: Params): Promise<string> {
    const skillParams = params === 'skill params';
    const directory = {
      'no SKILL.md': undefined,
      'own SKILL.md': '.promptscript/skills/demo',
      'inherited SKILL.md': 'other/.promptscript/skills/demo',
      'registry layer': 'registry/@skills/demo',
    }[base];
    if (directory) {
      const frontmatter = skillParams
        ? 'params:\n  lang:\n    type: string\n    default: ts\n'
        : '';
      const body = skillParams ? 'Body {{lang}}' : 'Body';
      await project.add(
        `${directory}/SKILL.md`,
        `---\nname: demo\ndescription: d\n${frontmatter}---\n\n${body}\n`
      );
    }

    const [file, reference] = {
      'no SKILL.md': ['.promptscript/base.prs', './base'],
      'own SKILL.md': ['.promptscript/base.prs', './base'],
      'inherited SKILL.md': ['other/.promptscript/project.prs', '../other/.promptscript/project'],
      'registry layer': ['registry/@org/base.prs', '@org/base'],
    }[base] as [string, string];
    const override = skillParams ? '@extend skills.demo { params: { lang: "go" } }\n' : '';
    const meta =
      params === 'template' ? '@meta { id: "b" syntax: "1.6.0" params: { who: string } }\n' : META;
    const changes = statements(form, params === 'template' ? ' {{who}}' : '');
    const args = params === 'template' ? '(who: "bob")' : '';

    if (way === 'same file') {
      const layered = base === 'inherited SKILL.md' || base === 'registry layer';
      if (!layered) return `${DECLARED}${changes}${override}`;
      await project.add(file, `${META}${DECLARED}`);
      return `@inherit ${reference}\n${changes}${override}`;
    }
    await project.add(file, `${meta}${DECLARED}${changes}`);
    const statement = way === '@inherit' ? '@inherit' : '@use';
    const alias = way === 'alias' ? ' as q' : '';
    return `${statement} ${reference}${args}${alias}\n${override}`;
  }

  it.each(CELLS)('%s, %s, %s, %s', async (base, form, way, params) => {
    const source = await write(base, form, way, params);

    const { canonicalAst } = await project.resolve(source, '1.6.0');

    const block = canonicalAst.blocks.find((candidate) => candidate.name === 'skills');
    const demo = (block?.content as ObjectContent).properties['demo'] as Record<string, Value>;
    const content = demo['content'] as string | { value: string };
    const text = typeof content === 'string' ? content : content.value;
    expect(text.trim()).toBe(expected(base, form, way, params));
  });

  const skill = async (source: string): Promise<{ text: string; skills: ObjectContent }> => {
    const { canonicalAst } = await project.resolve(source, '1.6.0');
    const block = canonicalAst.blocks.find((candidate) => candidate.name === 'skills');
    const skills = block?.content as ObjectContent;
    const demo = skills.properties['demo'] as Record<string, Value>;
    const content = demo['content'] as string | { value: string };
    return { text: (typeof content === 'string' ? content : content.value).trim(), skills };
  };
  const skillMd = (directory: string, body: string, frontmatter = ''): Promise<string> =>
    project.add(
      `${directory}/SKILL.md`,
      `---\nname: demo\ndescription: d\n${frontmatter}---\n\n${body}\n`
    );
  const APPEND = '@extend skills.demo.content { """One""" }\n';

  it.each(['@inherit', '@use'])(
    'keeps a @skills block with a text which %s brings in with parameters',
    async (statement) => {
      await skillMd('.promptscript/skills/demo', 'Body');
      await project.add(
        '.promptscript/base.prs',
        '@meta { id: "b" syntax: "1.6.0" params: { who: string } }\n' +
          '@identity { """I am {{who}}""" }\n@skills { """Use the skills well.""" }\n'
      );

      const { text } = await skill(`${statement} ./base(who: "bob")\n${DECLARED}`);

      expect(text).toBe('Body');
    }
  );

  it.each([
    ['the entry appends', '', APPEND],
    ['the inherited project appends', APPEND, ''],
  ])('reads the SKILL.md of the entry again when %s', async (_name, below, above) => {
    await skillMd('other/.promptscript/skills/demo', 'Parent body');
    await skillMd('.promptscript/skills/demo', 'Own body');
    await project.add('other/.promptscript/project.prs', `${META}${DECLARED}${below}`);

    const { text } = await skill(`@inherit ../other/.promptscript/project\n${above}`);

    expect(text).toBe('Own body\n\nOne');
  });

  it.each(['@inherit', '@use'])(
    'takes the skill params of a redeclaration which %s precedes',
    async (statement) => {
      await skillMd(
        '.promptscript/skills/demo',
        'Body {{lang}}',
        'params:\n  lang:\n    type: string\n    default: ts\n'
      );
      await project.add('.promptscript/base.prs', `${META}${DECLARED}${APPEND}`);
      const redeclared = '@skills { demo: { description: "d" params: { lang: "go" } } }';

      const { text } = await skill(`${statement} ./base\n${redeclared}`);

      expect(text).toBe('Body go\n\nOne');
    }
  );

  it('keeps an appended text through composition', async () => {
    await skillMd('.promptscript/skills/demo', 'Body');
    await project.add(
      '.promptscript/phase.prs',
      `${META}@skills { phase: { description: "f" content: """Phase""" } }\n`
    );

    const { text } = await skill(`${DECLARED}${APPEND}@extend skills { @use ./phase }`);

    expect(text).toMatch(/^Body\n\nOne\n\n## Phase 1: phase\n[^]*Phase$/);
  });

  it.each([
    ['appended', APPEND],
    ['replaced', '@extend skills.demo { content: """New""" }\n'],
  ])('clears what a base %s when the entry declares the content again', async (_name, change) => {
    await skillMd('.promptscript/skills/demo', 'Body');
    await project.add('.promptscript/base.prs', `${META}${DECLARED}${change}`);

    const { text } = await skill(`@inherit ./base\n${DECLARED}`);

    expect(text).toBe('Body');
  });
});
