import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TEXT_PARTS, type TextContent, type Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { blockEntry } from './skill-project.js';

type Files = Record<string, string>;

const FILE = '.promptscript/skills/s/SKILL.md';
const LIBRARY = 'registry/@co';
const LOCAL = 'sub/.promptscript';

const block = (fields: string, ...uses: string[]): string => {
  const lines = uses.map((path) => `  @use ${path}\n`).join('');
  return `@skills {\n  s: { description: "d" ${fields} }\n${lines}}\n`;
};
const phase = (name: string, text: string): string =>
  `@skills { ${name}: { description: "${name}" content: """\n${text}\n""" } }\n`;
const skillMd = (body: string, fields = ''): string =>
  `---\nname: s\ndescription: d\n${fields}---\n${body}\n`;

/** The internal keys which the formatters and the validator read. */
const RESULT_KEYS = new Set([
  '__baseSource',
  '__composedFrom',
  '__definitionBases',
  '__layerTrace',
  '__rawFrontmatter',
  '__referenceSources',
]);

/** The other internal keys in a result, as a property or as the name of a field. */
function internalKeys(value: unknown): string[] {
  if (typeof value !== 'object' || value === null) return [];
  const name = 'name' in value && typeof value.name === 'string' ? [value.name] : [];
  const keys = [...Object.keys(value), ...name].filter(
    (key) => key.startsWith('__') && !RESULT_KEYS.has(key)
  );
  return [...keys, ...Object.values(value).flatMap(internalKeys)];
}

const IMPORTS = [
  { syntax: '1.4.0', folder: LIBRARY, parent: '@inherit @co/base\n' },
  { syntax: '1.7.0', folder: LIBRARY, parent: '@inherit @co/base\n' },
  { syntax: '1.7.0', folder: LIBRARY, parent: '@use @co/base\n' },
  { syntax: '1.4.0', folder: LOCAL, parent: `@inherit ./${LOCAL}/base\n` },
  { syntax: '1.7.0', folder: LOCAL, parent: `@inherit ./${LOCAL}/base\n` },
  { syntax: '1.7.0', folder: LOCAL, parent: `@use ./${LOCAL}/base\n` },
];
const SEALS = ['', 'sealed: ["content"]'];
const cases = IMPORTS.flatMap((from) => SEALS.map((seal) => ({ ...from, seal })));

describe('a SKILL.md with the text of the phases of an import', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-phases-in-file-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** The skill of the project, or the first error. */
  async function resolve(
    { syntax, folder }: { syntax: string; folder: string },
    files: Files
  ): Promise<{ skill: Record<string, Value>; text: string }> {
    const dir = await mkdtemp(join(root, 'p-'));
    const all: Files = {
      [`${folder}/base.prs`]: block('content: "library"', './first', './second'),
      [`${folder}/first.prs`]: phase('first', 'first phase\nwith two lines'),
      [`${folder}/second.prs`]: phase('second', 'second phase'),
      'own.prs': phase('own', 'own phase'),
      'last.prs': phase('last', 'last phase'),
      ...files,
    };
    for (const [name, text] of Object.entries(all)) {
      const lacksMeta = name.endsWith('.prs') && !text.startsWith('@meta');
      const meta = lacksMeta ? `@meta { id: "t" syntax: "${syntax}" }\n` : '';
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), meta + text);
    }
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      projectRoot: dir,
      localPath: join(dir, '.promptscript'),
    });
    const result = await resolver.resolve(join(dir, 'project.prs'));
    const { canonicalAst, errors } = result;
    if (errors.length > 0) return { skill: {}, text: errors[0]!.message };
    expect(internalKeys(result)).toEqual([]);
    const skill = blockEntry(canonicalAst ?? undefined, 'skills', 's');
    const content = skill['content'] as TextContent | string | undefined;
    return { skill, text: (typeof content === 'string' ? content : content?.value) ?? '' };
  }

  const baseOf = ({ folder }: { folder: string }, seal: string): Files => ({
    [`${folder}/base.prs`]: block(`content: "library" ${seal}`, './first', './second'),
  });

  it.each(cases)(
    'should print the phases once: $syntax, $parent, $seal',
    async ({ seal, ...from }) => {
      const files = { ...baseOf(from, seal), 'project.prs': from.parent };
      const { text: whole } = await resolve(from, files);
      expect(whole).toMatch(/^library\n\n[^]*first phase[^]*second phase$/);

      const bodies = [whole, `\n${whole}  \n\n\n`, whole.replaceAll('\n', '\r\n')];
      for (const body of bodies) {
        const { text } = await resolve(from, { ...files, [FILE]: skillMd(body) });

        expect(text.replaceAll('\r\n', '\n').trim(), JSON.stringify(body)).toBe(whole);
      }
    }
  );

  it.each(cases)(
    'should print an own phase once after them: $syntax, $parent, $seal',
    async ({ seal, ...from }) => {
      const files = { ...baseOf(from, seal), 'project.prs': from.parent };
      const { text: whole } = await resolve(from, files);
      const own = { ...files, 'project.prs': `${from.parent}${block('', './own')}` };
      const { text: all } = await resolve(from, own);
      const { text: found } = await resolve(from, { ...own, [FILE]: skillMd(whole) });
      const { text: complete } = await resolve(from, { ...own, [FILE]: skillMd(all) });

      expect(found).toBe(all);
      expect(complete).toBe(all);
    }
  );

  it.each(IMPORTS)(
    'should append the phases to a body which is not the whole text: $syntax, $parent',
    async (from) => {
      const files = { 'project.prs': from.parent };
      const { text: whole } = await resolve(from, files);
      const phases = whole.slice('library\n\n'.length);
      const first = whole.slice(0, whole.indexOf('second phase')).trimEnd();
      const bodies = [
        'library',
        'other',
        first,
        phases,
        `before\n\n${phases}\n\nafter`,
        `${whole}\n\nafter`,
        `other\n\n${phases}`,
        whole.replace('two lines', 'two  lines'),
      ];

      for (const body of bodies) {
        const { text } = await resolve(from, { ...files, [FILE]: skillMd(body) });

        expect(text, body).toBe(`${body}\n\n${phases}`);
      }
    }
  );

  it.each(IMPORTS)(
    'should print the phases of a skill without a content once: $syntax, $parent',
    async (from) => {
      const files = {
        [`${from.folder}/base.prs`]: block('', './first'),
        'project.prs': from.parent,
      };
      const { text: whole } = await resolve(from, files);

      const { text } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

      expect(whole).toContain('first phase');
      expect(text).toBe(whole);
    }
  );

  it.each(IMPORTS)(
    'should print the phases of a library with a SKILL.md once: $syntax, $parent',
    async (from) => {
      const files = {
        [`${from.folder}/base.prs`]: block('', './first'),
        'registry/@skills/s/SKILL.md': skillMd('library file'),
        'project.prs': from.parent,
      };
      const { text: whole } = await resolve(from, files);

      const { text } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

      expect(whole).toMatch(/first phase/);
      expect(text).toBe(whole);
    }
  );

  // An inherited project reads the file of the registry itself, so its text has that body
  it.each(cases.filter(({ folder }) => folder === LIBRARY))(
    'should print the phases once when the library has a SKILL.md and the body is only them: $syntax, $parent, $seal',
    async ({ seal, ...from }) => {
      const files = {
        [`${from.folder}/base.prs`]: block(seal, './first'),
        'project.prs': from.parent,
      };
      const { text: phases } = await resolve(from, files);
      const library = { ...files, 'registry/@skills/s/SKILL.md': skillMd('library file') };

      const { text } = await resolve(from, { ...library, [FILE]: skillMd(phases) });

      expect(phases).toContain('first phase');
      expect(text).toBe(phases);
    }
  );

  it.each(IMPORTS)(
    'should keep the references and the tools of the phases: $syntax, $parent',
    async (from) => {
      const files = {
        [`${from.folder}/first.prs`]:
          '@skills { first: { description: "f" content: "first phase"' +
          ' references: ["./notes.md"] allowedTools: ["Read"] } }\n',
        [`${from.folder}/notes.md`]: 'notes\n',
        'project.prs': from.parent,
      };
      const { text: whole, skill: before } = await resolve(from, files);

      const { text, skill } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

      expect(text).toBe(whole);
      expect(before['allowedTools']).toEqual(['Read']);
      expect(skill['allowedTools']).toEqual(before['allowedTools']);
      expect(JSON.stringify(before['references'])).toContain('notes.md');
      expect(skill['references']).toEqual(before['references']);
    }
  );

  it.each(IMPORTS)(
    'should print each phase once with a parent in the project: $syntax, $parent',
    async (from) => {
      const files = {
        'parent.prs': `${from.parent}${block('', './own')}`,
        'project.prs': `@inherit ./parent\n${block('', './last')}`,
      };
      const { text: library } = await resolve(from, { 'project.prs': from.parent });
      const { text: parent } = await resolve(from, {
        ...files,
        'project.prs': '@inherit ./parent\n',
      });
      const { text: all } = await resolve(from, files);
      expect(all).toMatch(/own phase[^]*last phase$/);

      for (const body of [library, parent, all]) {
        const { text } = await resolve(from, { ...files, [FILE]: skillMd(body) });

        expect(text, body).toBe(all);
      }
      const { text: other } = await resolve(from, { ...files, [FILE]: skillMd('other') });
      expect(other).toBe(all.replace('library', 'other'));
    }
  );

  it.each(IMPORTS)(
    'should compare the text with the arguments of the project: $syntax, $parent',
    async (from) => {
      const params = 'params:\n  who:\n    type: string\n    default: you\n';
      const files = {
        [`${from.folder}/base.prs`]: block('', './first'),
        'registry/@skills/s/SKILL.md': skillMd('for {{who}}', params),
        'project.prs': from.parent,
      };
      const { text: whole } = await resolve(from, files);
      expect(whole).toMatch(/^for you\n\n/);
      const own = { ...files, 'project.prs': `${from.parent}${block('who: "me"')}` };
      const { text: mine } = await resolve(from, own);

      const file = { [FILE]: skillMd(whole.replace('for you', 'for {{who}}'), params) };

      expect((await resolve(from, { ...files, ...file })).text).toBe(whole);
      expect((await resolve(from, { ...own, ...file })).text).toBe(mine);
    }
  );

  it('should ignore a file of the registry which cannot be read when the project has one', async () => {
    const files = {
      'registry/@co/base.prs': block('', './first'),
      'registry/@skills/s/SKILL.md': skillMd('library', 'params: text\n'),
      'project.prs': '@inherit @co/base\n',
      [FILE]: skillMd('mine'),
    };

    const { text } = await resolve(IMPORTS[0]!, files);

    expect(text).toMatch(/^mine\n\n[^]*with two lines$/);
  });

  it('should keep the file of each text when the body has the phases', async () => {
    const files = { 'project.prs': '@inherit @co/base\n' };
    const { text: whole } = await resolve(IMPORTS[1]!, files);
    const own = `@inherit @co/base\n${block('', './own')}`;

    const { skill } = await resolve(IMPORTS[1]!, { 'project.prs': own, [FILE]: skillMd(whole) });

    const parts = (skill['content'] as TextContent).loc[TEXT_PARTS] ?? [];
    expect(parts[0]!.loc.file).toMatch(/SKILL\.md$/);
    expect(parts.length).toBeGreaterThan(1);
    for (const { loc } of parts.slice(1)) expect(loc.file).toMatch(/\/(own|project)\.prs$/);
  });

  describe('with params of the import', () => {
    const PLACES = [
      { syntax: '1.4.0', folder: LIBRARY, use: '@inherit ./m(v: "V")\n' },
      { syntax: '1.7.0', folder: LIBRARY, use: '@inherit ./m(v: "V")\n' },
      { syntax: '1.7.0', folder: LIBRARY, use: '@use ./m(v: "V")\n' },
    ];
    const template = (syntax: string, text: string): string =>
      `@meta { id: "m" syntax: "${syntax}" params: { v: string } }\n${text}`;

    it.each(PLACES)(
      'should ignore the variables of a text which the file replaces: $syntax, $use',
      async (from) => {
        const files = {
          'm.prs': template(from.syntax, block('content: "LIB {{zz}} {{v}}"')),
          'project.prs': from.use,
          [FILE]: skillMd('mine'),
        };

        expect((await resolve(from, files)).text).toBe('mine');
      }
    );

    it.each(PLACES)(
      'should ignore the variables of a file which the project replaces: $syntax, $use',
      async (from) => {
        const params = 'params:\n  x:\n    type: string\n    default: X\n';
        const files = {
          'phase.prs': phase('phase', 'the phase'),
          'm.prs': template(from.syntax, block('', './phase')),
          'registry/@skills/s/SKILL.md': skillMd('LIB {{x}} {{zz}}', params),
          'project.prs': from.use,
          [FILE]: skillMd('mine'),
        };

        expect((await resolve(from, files)).text).toMatch(/^mine\n\n[^]*the phase$/);
      }
    );

    it.each(PLACES)(
      'should compare the text of the import with its arguments: $syntax, $use',
      async (from) => {
        const files = {
          'phase.prs': phase('phase', 'the phase for {{v}}'),
          'm.prs': template(from.syntax, block('content: "LIB {{v}}"', './phase')),
          'project.prs': from.use,
        };
        const { text: whole } = await resolve(from, files);
        expect(whole).toMatch(/^LIB V\n\n[^]*the phase for V$/);

        const { text } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

        expect(text).toBe(whole);
      }
    );
  });

  it.each(IMPORTS)(
    'should print a phase of a later file once when the skill had no text: $syntax, $parent',
    async (from) => {
      const files = {
        [`${from.folder}/base.prs`]: block(''),
        'parent.prs': from.parent,
        'project.prs': `@inherit ./parent\n${block('', './own')}`,
      };
      const { text: whole } = await resolve(from, files);
      expect(whole).toMatch(/^## Phase[^]*own phase$/);

      const { text } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

      expect(text).toBe(whole);
    }
  );

  it.each(IMPORTS)(
    'should accept the phases of a skill which seals a content it has not: $syntax, $parent',
    async (from) => {
      const files = {
        [`${from.folder}/base.prs`]: block(SEALS[1]!, './first'),
        'project.prs': from.parent,
      };
      const { text: whole } = await resolve(from, files);
      expect(whole).toMatch(/^## Phase[^]*two lines$/);

      const { text } = await resolve(from, { ...files, [FILE]: skillMd(whole) });

      expect(text).toBe(whole);
    }
  );
});
