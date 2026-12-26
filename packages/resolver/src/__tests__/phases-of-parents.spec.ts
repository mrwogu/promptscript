import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TextContent, Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { blockEntry } from './skill-project.js';

type Files = Record<string, string>;

const ERROR = `Cannot change sealed property 'content' on skill "s"`;
const SEALED = 'sealed: ["content"]';
const PARENT = 'sub/.promptscript';
const FILE = '.promptscript/skills/s/SKILL.md';

const block = (fields: string, ...names: string[]): string => {
  const uses = names.map((name) => `  @use ./${name}\n`).join('');
  return `@skills {\n  s: { description: "d" ${fields} }\n${uses}}\n`;
};
const phase = (name: string, text: string): string =>
  `@skills { ${name}: { description: "${name}" content: "${text}" } }\n`;
const skillMd = (body: string): string => `---\nname: s\ndescription: d\n---\n${body}\n`;

/** The projects which the entry inherits. None of them reads the SKILL.md of the entry. */
const PARENTS: Record<string, Files> = {
  'a phase': { base: block('', 'p') },
  'its own content and a phase': { base: block('content: "own"', 'p') },
  'a phase two parents deep': { root: block('', 'p'), base: '@inherit ./root\n' },
  'a phase of each of two parents': {
    root: block('', 'p'),
    base: `@inherit ./root\n${block('', 't')}`,
  },
  'an appended text': {
    base: `${block('')}@extend skills.s.content { """appended""" }\n`,
  },
};

describe('phases of a parent and a SKILL.md of the project', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-parent-phases-'));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  /** The first error, or the text of the skill. */
  async function resolve(
    syntax: string,
    parent: string,
    project: string,
    body?: string
  ): Promise<string> {
    const dir = await mkdtemp(join(root, 'p-'));
    const parents = Object.entries(PARENTS[parent]!).map(([name, text]) => [
      `${PARENT}/${name}.prs`,
      text,
    ]);
    const files: Files = {
      [`${PARENT}/p.prs`]: phase('p', 'parent phase'),
      [`${PARENT}/t.prs`]: phase('t', 'third phase'),
      [`${PARENT}/seal.prs`]: `@inherit ./base\n${block(SEALED)}`,
      'q.prs': phase('q', 'project phase'),
      ...Object.fromEntries(parents),
      'project.prs': project,
      ...(body === undefined ? {} : { [FILE]: skillMd(body) }),
    };
    for (const [name, text] of Object.entries(files)) {
      const meta = name.endsWith('.prs') ? `@meta { id: "t" syntax: "${syntax}" }\n` : '';
      await mkdir(dirname(join(dir, name)), { recursive: true });
      await writeFile(join(dir, name), meta + text);
    }
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      projectRoot: dir,
      localPath: join(dir, '.promptscript'),
    });
    try {
      const { canonicalAst, errors } = await resolver.resolve(join(dir, 'project.prs'));
      if (errors.length > 0) return errors[0]!.message;
      return textOf(blockEntry(canonicalAst ?? undefined, 'skills', 's')['content']);
    } catch (error: unknown) {
      return (error as Error).message;
    }
  }

  const textOf = (content: Value | undefined): string =>
    typeof content === 'string' ? content : ((content as TextContent | undefined)?.value ?? '');

  const below = (own: string): string => `@inherit ./${PARENT}/base\n${own}`;
  const above = (own: string): string => `${own}@inherit ./${PARENT}/base\n`;
  const orders = [
    { syntax: '1.4.0', place: below },
    { syntax: '1.4.0', place: above },
    { syntax: '1.7.0', place: below },
  ];
  const cases = Object.keys(PARENTS).flatMap((parent) =>
    orders.map((order) => ({ parent, ...order }))
  );

  it.each(cases)(
    'should accept another text when only the project seals it: $parent, $syntax, $place.name',
    async ({ parent, syntax, place }) => {
      for (const phases of [[], ['q'], ['q', 'q']]) {
        const found = await resolve(syntax, parent, place(block(SEALED, ...phases)), 'other');

        expect(found, phases.join()).toMatch(/^other\n\n/);
      }
    }
  );

  it.each(
    Object.keys(PARENTS).flatMap((parent) =>
      ['1.4.0', '1.7.0'].map((syntax) => ({ parent, syntax }))
    )
  )(
    'should compare a phase of a parent as part of the skill which a parent seals: $parent, $syntax',
    async ({ parent, syntax }) => {
      const project = `@inherit ./${PARENT}/seal\n`;
      const inherited = await resolve(syntax, parent, project);

      expect(inherited).toMatch(/phase$|appended$/);
      expect(await resolve(syntax, parent, project, 'other')).toContain(ERROR);
      expect(await resolve(syntax, parent, project, inherited)).toBe(inherited);
    }
  );

  it.each(cases)(
    'should accept a file with the text of the parent: $parent, $syntax, $place.name',
    async ({ parent, syntax, place }) => {
      const inherited = await resolve(syntax, parent, place(block('')));

      const found = await resolve(syntax, parent, place(block(SEALED, 'q')), inherited);

      expect(found.split('\n\n## Phase')).toHaveLength(inherited.split('\n\n## Phase').length + 1);
      expect(found.startsWith(inherited)).toBe(true);
      expect(found).toMatch(/project phase$/);
    }
  );

  it.each(cases)(
    'should print the phases of all layers when nothing is sealed: $parent, $syntax, $place.name',
    async ({ parent, syntax, place }) => {
      const own = place(block('', 'q'));
      const inherited = await resolve(syntax, parent, own);

      const found = await resolve(syntax, parent, own, 'other');

      expect(found).toBe(`other\n\n${inherited.replace(/^own\n\n/, '')}`);
      expect(found).toMatch(/project phase$/);
    }
  );

  it('should print each text which the project adds after the one of the parent', async () => {
    const own = `@extend skills.s.content { """mine""" }\n${block(SEALED, 'q')}`;
    const inherited = await resolve('1.7.0', 'a phase', below(block('')));

    expect(await resolve('1.7.0', 'a phase', below(own), 'other')).toMatch(/^other\n\n/);
    const found = await resolve('1.7.0', 'a phase', below(own), inherited);
    expect(found.startsWith(`${inherited}\n\nmine\n\n`)).toBe(true);
    expect(found).toMatch(/project phase$/);
  });
});
