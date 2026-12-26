import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { blockEntry } from './skill-project.js';

type Files = Record<string, string>;

const LOCAL = '.promptscript/skills/s/SKILL.md';
const REGISTRY = '@skills/s/SKILL.md';
const NAMES = { content: 'content', allowedTools: 'allowedTools' };
const FORMS: [sealed: string, properties: string[]][] = [
  ['["content"]', [NAMES.content]],
  ['["allowedTools"]', [NAMES.allowedTools]],
  ['["content", "allowedTools"]', [NAMES.content, NAMES.allowedTools]],
  ['true', [NAMES.content, NAMES.allowedTools]],
];

const block = (fields: string, phase = 'p'): string =>
  `@skills {\n  s: { ${fields} }\n  @use ./${phase}\n}\n`;
const skillMd = (body: string, tool?: string): string => {
  const tools = tool === undefined ? [] : [`allowed-tools: [${tool}]`];
  return ['---', 'name: s', 'description: d', ...tools, '---', body, ''].join('\n');
};

describe('phases in a sealed skill with a SKILL.md', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-sealed-phases-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** The message of the first error, thrown or returned, or the skill. */
  async function resolve(files: Files, syntax: string): Promise<string | Record<string, Value>> {
    const dir = await mkdtemp(join(root, 'p-'));
    const phases = {
      'p.prs': '@skills { p: { description: "p" content: "PHASE" allowedTools: ["Read"] } }\n',
      'q.prs': '@skills { q: { description: "q" content: "OTHER" } }\n',
    };
    for (const [name, text] of Object.entries({ ...phases, ...files })) {
      const meta = name.endsWith('.prs') ? `@meta { id: "t" syntax: "${syntax}" }\n` : '';
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), meta + text);
    }
    const localPath = join(dir, '.promptscript');
    // The parents are files of a library, because a project can change its own seals
    const referenceRoots = { library: ['root.prs', 'base.prs'].map((name) => join(dir, name)) };
    const resolver = new Resolver({
      registryPath: dir,
      projectRoot: dir,
      localPath,
      referenceRoots,
    });
    try {
      const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
      return errors[0]?.message ?? blockEntry(canonicalAst ?? undefined, 'skills', 's');
    } catch (error: unknown) {
      return (error as Error).message;
    }
  }

  /** What the output prints: the content of the skill and the tools of the frontmatter. */
  function printed(skill: Record<string, Value>, property: string): unknown {
    const raw = skill['__rawFrontmatter'];
    if (property === NAMES.allowedTools && typeof raw === 'string') {
      const [line = ''] = /^allowed-tools:.*(?:\n[ -].*)*/m.exec(raw) ?? [];
      return line.match(/Read|Bash/g) ?? undefined;
    }
    const value = skill[property];
    return typeof value === 'object' && value !== null && 'value' in value ? value.value : value;
  }

  const below = (own: string): string => `@inherit ./base\n${own}`;
  const above = (own: string): string => `${own}@inherit ./base\n`;

  const cases = ['1.4.0', '1.7.0'].flatMap((syntax) =>
    FORMS.flatMap(([sealed, properties]) =>
      ['p', 'q'].flatMap((phase) =>
        [LOCAL, REGISTRY].map((path) => ({ syntax, sealed, properties, phase, path }))
      )
    )
  );
  /** Each SKILL.md has other content than the parent. Only one of them has the tool of its phase. */
  const FILES = [
    { tool: undefined, file: skillMd('n') },
    { tool: 'Read', file: skillMd('n', 'Read') },
    { tool: 'Bash', file: skillMd('n', 'Bash') },
  ];
  const cells = cases.flatMap((entry) =>
    [below, above].flatMap((place) => FILES.map((file) => ({ ...entry, place, ...file })))
  );
  type Cell = (typeof cells)[number];
  const sealsContent = ({ properties }: Cell): boolean => properties.includes(NAMES.content);
  /** From 1.5.0 a block above the @inherit adds no text when the parent has the same phase. */
  const hasOtherText = ({ syntax, place, phase }: Cell): boolean =>
    syntax === '1.4.0' || place === below || phase === 'q';
  const isStopped = (cell: Cell): boolean => sealsContent(cell) && hasOtherText(cell);
  const isChanged = (cell: Cell): boolean => sealsContent(cell) || cell.tool !== 'Read';
  const parentFiles = ({ sealed, place, phase }: Cell): Files => ({
    'base.prs': block(`description: "d" sealed: ${sealed}`),
    'project.prs': place(block('description: "d"', phase)),
  });
  const TITLE = '$syntax, sealed: $sealed, phase $phase, $path, $place.name, tool $tool';

  it.each(cells.filter(isStopped))(
    `should report the phase of the project which changes the content, with and without a file: ${TITLE}`,
    async (cell) => {
      const files = parentFiles(cell);

      for (const all of [files, { ...files, [cell.path]: cell.file }]) {
        expect(await resolve(all, cell.syntax)).toContain(
          `Cannot change sealed property 'content' on skill "s"`
        );
      }
    }
  );

  it.each(cells.filter((cell) => !isStopped(cell) && cell.path === LOCAL && isChanged(cell)))(
    `should report a local file with another value: ${TITLE}`,
    async (cell) => {
      const found = await resolve({ ...parentFiles(cell), [cell.path]: cell.file }, cell.syntax);

      const property = sealsContent(cell) ? NAMES.content : NAMES.allowedTools;
      expect(found).toContain(`Cannot change sealed property '${property}' on skill "s"`);
    }
  );

  it.each(cells.filter((cell) => !isStopped(cell) && (cell.path === REGISTRY || !isChanged(cell))))(
    `should keep the values of the parent without an error: ${TITLE}`,
    async (cell) => {
      const found = await resolve({ ...parentFiles(cell), [cell.path]: cell.file }, cell.syntax);

      expect(found).toBeTypeOf('object');
      const skill = found as Record<string, Value>;
      expect(printed(skill, NAMES.allowedTools)).toEqual(['Read']);
      expect(printed(skill, NAMES.content)).toContain('PHASE');
      // The file is read only when it changes nothing which is sealed
      expect(/^n\n/.test(String(printed(skill, NAMES.content)))).toBe(!isChanged(cell));
    }
  );

  it.each(
    ['1.4.0', '1.7.0'].flatMap((syntax) =>
      [below, above].flatMap((place) => [LOCAL, REGISTRY].map((path) => ({ syntax, place, path })))
    )
  )(
    'should report a phase of the library below its seal, unless its own file lists the tool: $syntax, $path, $place.name',
    async ({ syntax, place, path }) => {
      const files = {
        'root.prs': '@skills { s: { description: "d" sealed: ["allowedTools"] } }\n',
        'base.prs': `@inherit ./root\n${block('description: "d"')}`,
        'project.prs': place(block('description: "d"')),
      };
      const error = `Cannot change sealed property 'allowedTools' on skill "s"`;

      expect(await resolve(files, syntax)).toContain(error);
      expect(await resolve({ ...files, [path]: skillMd('n') }, syntax)).toContain(error);
      expect(await resolve({ ...files, [path]: skillMd('n', 'Bash') }, syntax)).toContain(error);
      const found = await resolve({ ...files, [path]: skillMd('n', 'Read') }, syntax);
      // The library is resolved without the files of the project
      if (path === LOCAL) expect(found).toContain(error);
      else expect(printed(found as Record<string, Value>, NAMES.allowedTools)).toEqual(['Read']);
    }
  );

  it.each(cases)(
    'should add its own phases to its own skill: $syntax, sealed: $sealed, phase $phase, $path',
    async ({ syntax, sealed, phase, path }) => {
      const own = block(`description: "d" sealed: ${sealed}`, phase);

      for (const { file } of FILES) {
        const found = await resolve({ 'project.prs': own, [path]: file }, syntax);

        expect(found).toBeTypeOf('object');
        expect(printed(found as Record<string, Value>, 'content')).toMatch(
          phase === 'p' ? /^n\n\n[^]*PHASE/ : /^n\n\n[^]*OTHER/
        );
      }
    }
  );

  it.each(['1.4.0', '1.7.0'])(
    'should refuse a tool of a phase above the @inherit which an own parent seals: %s',
    async (syntax) => {
      const found = await resolve(
        {
          'own.prs':
            '@skills { s: { description: "d" content: "c" allowedTools: ["A"] sealed: ["allowedTools"] } }\n',
          'project.prs': `${block('description: "d"')}@inherit ./own\n`,
        },
        syntax
      );

      expect(found).toContain(`Cannot change sealed property 'allowedTools' on skill "s"`);
    }
  );

  it.each([
    ['content', skillMd('n', 'Read')],
    ['allowedTools', skillMd('c')],
  ])('should report a change of %s when the project has the phase too', async (name, file) => {
    for (const sealed of [`["${name}"]`, 'true']) {
      const found = await resolve(
        {
          'base.prs': block(`description: "d" content: "c" sealed: ${sealed}`),
          'project.prs': above(block('')),
          [LOCAL]: file,
        },
        '1.7.0'
      );

      expect(found).toContain(`Cannot change sealed property '${name}' on skill "s"`);
    }
  });

  it.each(['content', 'allowedTools'])(
    'should know the seal of %s of each of two parents',
    async (name) => {
      const file = name === 'content' ? skillMd('n', 'Read') : skillMd('c');
      const files = {
        'root.prs': block('description: "d" content: "c" sealed: ["content"]'),
        'base.prs': '@inherit ./root\n@skills { s: { sealed: ["allowedTools"] } }\n',
        'project.prs': above(block('')),
        [LOCAL]: file,
      };

      expect(await resolve(files, '1.7.0')).toContain(
        `Cannot change sealed property '${name}' on skill "s"`
      );
    }
  );

  it('should not report a change of what the own parent of the project seals', async () => {
    const files = {
      'own.prs': block('description: "d" content: "c" sealed: true'),
      'project.prs': `${block('')}@inherit ./own\n`,
    };

    for (const { file } of FILES) {
      expect(await resolve({ ...files, [LOCAL]: file }, '1.7.0')).toBeTypeOf('object');
    }
  });

  it('should know who seals a skill which an @override writes again', async () => {
    const again = 'description: "d" content: "c" allowedTools: ["Read"] sealed: ["allowedTools"]';
    const files = {
      'base.prs': `@skills { s: { ${again} } }\n`,
      'project.prs': `${above(block(''))}@override skills.s { { ${again} } }\n`,
    };

    expect(await resolve({ ...files, [LOCAL]: skillMd('c', 'Read') }, '1.7.0')).toBeTypeOf(
      'object'
    );
    expect(await resolve({ ...files, [LOCAL]: skillMd('c') }, '1.7.0')).toContain(
      `Cannot change sealed property 'allowedTools' on skill "s"`
    );
  });
});
