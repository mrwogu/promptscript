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
      const meta = name.endsWith('.prs') ? `@meta { id: "t" syntax: "${syntax}" }\n` : '';
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), meta + text);
    }
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      projectRoot: dir,
      localPath: join(dir, '.promptscript'),
    });
    const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
    if (errors.length > 0) return { skill: {}, text: errors[0]!.message };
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
});
