import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { ObjectContent } from '@promptscript/core';
import { Resolver, type ResolvedAST } from '../resolver.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

const SKILL = '.promptscript/skills/review/SKILL.md';
const PARENT = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
const CHILD = '@meta { id: "p" syntax: "1.6.0" }\n@inherit ./b(lang: "py")\n';
const skill = (description: string, body: string): string =>
  `---\nname: review\ndescription: ${description}\nparams:\n  language:\n    type: string\n---\n${body}\n`;

async function resolve(files: Record<string, string>): Promise<ResolvedAST> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-placeholders-'));
  directories.push(root);
  for (const [name, content] of Object.entries({ 'p.prs': CHILD, ...files })) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  const resolver = new Resolver({
    registryPath: join(root, 'registry'),
    projectRoot: root,
    localPath: join(root, '.promptscript'),
  });
  return resolver.resolve(join(root, 'p.prs'));
}

const reviewSkill = async (files: Record<string, string>): Promise<Record<string, unknown>> => {
  const result = await resolve(files);
  expect(result.errors).toEqual([]);
  const skills = result.canonicalAst!.blocks.find((block) => block.name === 'skills')!;
  return (skills.content as ObjectContent).properties['review'] as Record<string, unknown>;
};

describe('a {{name}} in the files of a skill of a parameterized parent', () => {
  const parent = `${PARENT}@skills { review: { params: { language: {{lang}} } } }\n`;

  it.each([
    ['the description', skill('Reviews {{language}}', 'BODY {{language}} end.'), {}],
    ['the body, without a parameter', skill('d', 'BODY {{language}} {{other}} end.'), {}],
    [
      'a resource file',
      skill('d', 'BODY {{language}} end.'),
      { '.promptscript/skills/review/notes.md': 'Use {{other}} here.\n' },
    ],
  ])('should build with one in %s', async (_place, source, extra) => {
    const result = await resolve({ [SKILL]: source, 'b.prs': parent, ...extra });

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).toContain('BODY py ');
  });

  it('should keep a name which no parameter has as it is written', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} {{other}} end.'),
      'b.prs': parent,
    });

    expect(JSON.stringify(result)).toContain('BODY py {{other}} end.');
  });

  it('should still refuse an unknown name written in the .prs file', async () => {
    const result = await resolve({
      [SKILL]: skill('d', 'BODY {{language}} end.'),
      'b.prs': `${PARENT}@skills { review: { description: "{{nope}}" language: "go" } }\n`,
    });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('a {{name}} in an imported SKILL.md which a parent has a value for', () => {
  const EXT =
    '---\nname: review\ndescription: Reviews {{lang}}\nlicense: L {{lang}}\n---\nBODY {{lang}}\n';
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';

  it('should fill the raw frontmatter', async () => {
    const skill = await reviewSkill({
      'ext/review.md': EXT,
      'b.prs': `${META}@use ./ext/review.md\n`,
    });

    expect(skill['__rawFrontmatter']).toContain('description: Reviews py');
    expect(skill['__rawFrontmatter']).toContain('license: L py');
  });

  it('should fill the frontmatter and the resource files of an extended skill', async () => {
    const skill = await reviewSkill({
      'ext/review/SKILL.md': EXT,
      'ext/review/notes.md': 'Use {{lang}} and {{other}} here.\n',
      'b.prs': `${META}@use ./ext\n@extend skills.review { content: "E" }\n`,
    });

    expect(JSON.stringify(skill['resources'])).toContain('Use py and {{other}} here.');
    expect(skill['__rawFrontmatter']).toContain('Reviews py');
  });
});

describe('a {{name}} in the parsed frontmatter of a skill of a parameterized parent', () => {
  const file = (extra = ''): string =>
    `---\nname: review\ndescription: Reviews {{language}}\nmetadata: { a: "M {{language}}" }\nparams:\n  language:\n    type: string\n${extra}---\nBODY {{language}}\n`;
  const DEFAULT = file('    default: go\n');
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const ARGUMENT = `${META}@skills { review: { params: { language: {{lang}} } } }\n`;

  it.each([
    ['a native skill with an argument', { [SKILL]: file(), 'b.prs': ARGUMENT }, 'Reviews py'],
    [
      'a native skill with a default',
      { [SKILL]: DEFAULT, 'b.prs': `${META}@skills { review: {} }\n` },
      'Reviews go',
    ],
    [
      'an imported skill',
      { 'ext/review/SKILL.md': DEFAULT, 'b.prs': `${META}@use ./ext/review/SKILL.md\n` },
      'Reviews {{language}}',
    ],
    [
      'an imported directory',
      { 'ext/review/SKILL.md': DEFAULT, 'b.prs': `${META}@use ./ext\n` },
      'Reviews {{language}}',
    ],
    [
      'two levels of @inherit',
      {
        [SKILL]: file(),
        'c.prs': ARGUMENT.replace('id: "b"', 'id: "c"'),
        'b.prs': `${META}@inherit ./c(lang: "rs")\n`,
      },
      'Reviews rs',
    ],
  ])('should build %s', async (_form, files, description) => {
    const skill = await reviewSkill(files);

    expect(skill['description']).toBe(description);
    expect(skill['metadata']).toEqual({ a: 'M {{language}}' });
  });

  it('should give the value of the parent to a name which it has', async () => {
    const skill = await reviewSkill({
      'ext/review/SKILL.md': '---\nname: review\ndescription: For {{lang}} and {{x}}\n---\nBODY\n',
      'b.prs': `${META}@use ./ext/review/SKILL.md\n`,
    });

    expect(skill['description']).toBe('For py and {{x}}');
  });

  it('should report a required parameter without a value', async () => {
    const files = { [SKILL]: file(), 'b.prs': `${META}@skills { review: {} }\n` };

    await expect(resolve(files)).rejects.toThrow('Missing required skill parameter: language');
  });

  it('should still refuse another unknown name written in the .prs file', async () => {
    const result = await resolve({
      [SKILL]: file(),
      'b.prs': `${META}@skills { review: { description: "{{nope}}" language: "go" } }\n`,
    });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('resources of a skill written in a parameterized .prs file', () => {
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const extend = (content: string): string =>
    `${META}@skills { review: {} }\n@extend skills.review { resources: [{ relativePath: "x.md" content: ${content} }] }\n`;
  const skill = '---\nname: review\ndescription: Reviews\n---\nBODY\n';

  it('should fill a template expression', async () => {
    const result = await resolve({ [SKILL]: skill, 'b.prs': extend('{{lang}}') });

    expect(result.errors).toEqual([]);
    const skills = result.canonicalAst!.blocks.find((block) => block.name === 'skills')!;
    expect((skills.content as ObjectContent).properties['review']).toMatchObject({
      resources: [{ relativePath: 'x.md', content: 'py' }],
    });
  });

  it('should refuse an unknown name', async () => {
    const result = await resolve({ [SKILL]: skill, 'b.prs': extend('"{{nope}}"') });

    expect(result.errors.map((error) => error.message).join()).toContain('{{nope}}');
  });
});

describe('a name which nothing fills in the text of a .prs file', () => {
  const META = '@meta { id: "b" syntax: "1.6.0" params: { lang: string } }\n';
  const EXT = 'ext/review/SKILL.md';
  const source = (extra = ''): string =>
    `---\nname: review\ndescription: Reviews {{language}}\nmetadata: { a: "M {{language}}" }\nparams:\n  language:\n    type: string\n${extra}---\nBODY {{language}}\n`;
  const DEFAULT = '    default: go\n';
  const USE = '@use ./ext/review/SKILL.md\n';
  const argument = '{ params: { language: {{language}} } }';
  const messages = async (files: Record<string, string>): Promise<string> =>
    (await resolve(files)).errors.map((error) => error.message).join();

  it.each([
    ['an argument of an imported skill', '', `${USE}@skills { review: ${argument} }`],
    [
      'an argument with @extend',
      '',
      `@use ./ext/review/SKILL.md as r\n@extend r.skills.review ${argument}`,
    ],
    [
      'a description of an imported skill',
      DEFAULT,
      `${USE}@skills { review: { description: "D {{language}}" } }`,
    ],
    [
      'a description with @extend',
      DEFAULT,
      `${USE}@extend skills.review { description: "D {{language}}" }`,
    ],
    [
      'a metadata entry of an imported skill',
      DEFAULT,
      `${USE}@skills { review: { metadata: { own: "D {{language}}" } } }`,
    ],
    [
      'a raw frontmatter',
      DEFAULT,
      `${USE}@skills { review: { __rawFrontmatter: "x: {{language}}" } }`,
    ],
  ])('should be an error in %s', async (_place, extra, text) => {
    const files = { [EXT]: source(extra), 'b.prs': `${META}${text}\n` };

    expect(await messages(files)).toContain("Undefined template variable '{{language}}'");
  });

  it('should be an error in an argument of a native skill', async () => {
    const files = { [SKILL]: source(), 'b.prs': `${META}@skills { review: ${argument} }\n` };

    expect(await messages(files)).toContain("Undefined template variable '{{language}}'");
  });

  it.each(['skills', 'standards', 'agents', 'shortcuts'])(
    'should be an error in @%s with the key of the resolver',
    async (block) => {
      const entry = 's: { description: "D {{nope}}" content: "c {{nope}}"';
      const own = `${entry} __fileValues: { description: "D {{nope}}" content: "c {{nope}}" } }`;

      const found = await messages({ 'b.prs': `${META}@${block} { ${own} }\n` });

      expect(found).toContain('The key "__fileValues" is reserved');
      expect(await messages({ 'b.prs': `${META}@${block} { ${entry} } }\n` })).toContain(
        '{{nope}}'
      );
    }
  );

  it.each([
    ['@extend', '@extend skills.review { __fileValues: { description: "x" } }'],
    ['a target path', '@extend skills.review.__fileValues { description: "x" }'],
    ['a quoted key', '@skills { review: { "__fileValues": { description: "x" } } }'],
  ])('should refuse the key of the resolver in %s', async (_form, text) => {
    const files = { [EXT]: source(DEFAULT), 'b.prs': `${META}${USE}${text}\n` };

    expect(await messages(files)).toContain('The key "__fileValues" is reserved');
  });

  it('should allow the name of the key in a text', async () => {
    const files = { 'b.prs': `${META}@context { """The key __fileValues is reserved.""" }\n` };

    expect(await messages(files)).toBe('');
  });

  it('should not leave the key of the resolver in the result', async () => {
    const files = { [EXT]: source(DEFAULT), 'b.prs': `${META}${USE}` };

    const result = await resolve(files);

    expect(result.errors).toEqual([]);
    expect(JSON.stringify(result)).not.toContain('__fileValues');
  });
});
