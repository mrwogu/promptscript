import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { blockBodyToContent } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const meta = (syntax: string): string => `@meta { id: "t" syntax: "${syntax}" }\n`;
const skill = (fields: string): string => `@skills { s: { ${fields} } }\n`;
const CONTENT = 'Cannot change sealed property \'content\' on skill "s"';
const SEALED = 'Cannot change protected property \'sealed\' on skill "s"';

describe('sealed when a skill is merged by name', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-sealed-merge-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function resolveProject(files: Record<string, string>) {
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(root, name)), { recursive: true });
      await writeFile(join(root, name), text);
    }
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const value = content && 'properties' in content ? content.properties['s'] : undefined;
    return { messages: errors.map(({ message }) => message), skill: value, errors };
  }

  const ways: [string, string][] = [
    ['1.2.0', '@inherit ./base\n'],
    ['1.7.0', '@inherit ./base\n'],
    ['1.7.0', '@use ./base\n'],
  ];

  describe.each(ways)('syntax %s with %s', (syntax, statement) => {
    it.each([
      ['["content"]', 'content: "n"', [CONTENT]],
      ['true', 'content: "n"', [CONTENT]],
      ['["content"]', 'sealed: false', [SEALED]],
      ['true', 'sealed: ["content"]', [SEALED]],
      ['["content"]', 'content: "c" description: "n"', []],
      ['["content"]', 'sealed: ["description"]', []],
    ])('should check sealed: %s and { %s }', async (sealed, local, expected) => {
      const { messages, errors } = await resolveProject({
        'base.prs': meta(syntax) + skill(`description: "d" content: "c" sealed: ${sealed}`),
        'project.prs': meta(syntax) + statement + skill(local),
      });

      expect(messages).toEqual(expected);
      expect(errors.map(({ location }) => location?.file)).toEqual(
        expected.map(() => join(root, 'project.prs'))
      );
    });
  });

  it('should keep the inherited value when @inherit is below the skill', async () => {
    const { messages, skill: merged } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'project.prs': `${meta('1.7.0')}${skill('content: "n" sealed: false')}@inherit ./base\n`,
    });

    expect(messages).toEqual([]);
    expect(merged).toMatchObject({ content: 'c', sealed: ['content'] });
  });

  it('should report a change in a file between the base and the project', async () => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'mid.prs': `${meta('1.7.0')}@inherit ./base\n${skill('content: "n"')}`,
      'project.prs': `${meta('1.7.0')}@inherit ./mid\n`,
    });

    expect(messages).toEqual([CONTENT]);
  });

  it('should keep the seal for a later @extend', async () => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill('description: "d" content: "c" sealed: ["content"]'),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill('sealed: []')}@extend skills.s { content: "n" }\n`,
    });

    expect(messages).toEqual([expect.stringContaining("sealed property 'content'")]);
  });

  const LISTS = 'allowedTools: ["A", "A"]';
  it.each([
    ['a text block', 'content: "c"', 'content: """c"""'],
    ['a string', 'content: """c"""', 'content: "c"'],
    ['a list with duplicates', LISTS, LISTS],
  ])('should accept an equal value: %s', async (_name, base, local) => {
    const files = {
      'base.prs': meta('1.7.0') + skill(`description: "d" ${base} sealed: true`),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill(local)}`,
      'over.prs': `${meta('1.7.0')}@use ./base\n@override skills.s { { description: "d" ${local} sealed: true } }\n`,
    };

    const merged = await resolveProject(files);
    const replaced = await resolveProject({ ...files, 'project.prs': files['over.prs'] });

    expect(merged.messages).toEqual([]);
    expect(replaced.messages).toEqual([]);
  });

  it('should accept the text of a SKILL.md as a string', async () => {
    const { messages } = await resolveProject({
      'k/SKILL.md': '---\nname: s\ndescription: d\n---\nBody\n',
      'mid.prs': `${meta('1.7.0')}@use ./k\n${skill('sealed: ["content"]')}`,
      'project.prs': `${meta('1.7.0')}@use ./mid\n${skill('content: "Body"')}`,
    });

    expect(messages).toEqual([]);
  });

  it.each([
    ['["""content"""]', 'references: ["r.md"]', []],
    ['["""content"""]', 'content: "n"', [CONTENT]],
    ['"content"', 'content: "n"', [CONTENT]],
  ])('should read the names in sealed: %s and { %s }', async (sealed, local, expected) => {
    const { messages } = await resolveProject({
      'base.prs': meta('1.7.0') + skill(`description: "d" content: "c" sealed: ${sealed}`),
      'project.prs': `${meta('1.7.0')}@use ./base\n${skill(local)}`,
    });

    expect(messages).toEqual(expected);
  });

  it.each([
    ['1.2.0', skill('content: "n"')],
    ['1.7.0', skill('content: "n"')],
    ['1.2.0', '@extend skills.s { content: "n" }\n'],
    ['1.7.0', '@extend skills.s.content { """n""" }\n'],
    ['1.7.0', '@override skills.s.content { "n" }\n'],
  ])('should report a change while sealed has no value: %s %s', async (syntax, change) => {
    const params = (name: string): string =>
      `@meta { id: "t" syntax: "${syntax}" params: { ${name}: string } }\n`;

    const resolved = resolveProject({
      'base.prs': params('p') + skill('description: "d" content: "c" sealed: ["{{p}}"]'),
      'mid.prs': `${params('q')}@inherit ./base(p: "{{q}}")\n${change}`,
      'project.prs': `${meta(syntax)}@inherit ./mid(q: "content")\n`,
    });

    expect((await resolved).messages).toEqual([
      expect.stringContaining("the name '{{q}}' in 'sealed' has no value yet"),
    ]);
  });

  describe('with an inline @use', () => {
    const TOOLS = 'Cannot change sealed property \'allowedTools\' on skill "s"';
    const SEALED_SKILL =
      '@skills { s: { description: "d" content: "c" allowedTools: ["a"] sealed: ["content", "allowedTools"] } }\n';
    const same = '@skills {\n  s: { description: "d" }\n  @use ./phase\n}\n';
    const other = '@skills {\n  t: { description: "t" content: "t" }\n  @use ./phase\n}\n';
    const only = '@skills {\n  @use ./phase\n}\n';
    const files = (syntax: string, project: string, base = SEALED_SKILL) => ({
      'phase.prs': `${meta(syntax)}@skills { phase: { description: "p" content: "p" allowedTools: ["b"] } }\n`,
      'base.prs': meta(syntax) + base,
      'project.prs': meta(syntax) + project,
    });

    it.each([
      ['1.2.0', `@inherit ./base\n${same}`],
      ['1.2.0', `${same}@inherit ./base\n`],
      ['1.7.0', `@inherit ./base\n${same}`],
      ['1.7.0', `@use ./base\n${same}`],
      ['1.2.0', '@inherit ./base\n@extend skills {\n  @use ./phase\n}\n'],
      ['1.7.0', '@inherit ./base\n@extend skills {\n  @use ./phase\n}\n'],
      ['1.2.0', '@inherit ./base\n@extend skills.s {\n  @use ./phase\n}\n'],
      ['1.7.0', '@inherit ./base\n@extend skills.s {\n  @use ./phase\n}\n'],
      [
        '1.7.0',
        `@use ./base\n@override skills {\n${SEALED_SKILL.slice(9, -2)}\n  @use ./phase\n}\n`,
      ],
    ])('should report phases in a sealed skill: %s %s', async (syntax, project) => {
      const { messages } = await resolveProject(files(syntax, project));

      expect(messages).toEqual([CONTENT, TOOLS]);
    });

    it('should report phases when the sealed skill comes after the block', async () => {
      const { messages } = await resolveProject(files('1.7.0', `${same}@inherit ./base\n`));

      expect(messages).toEqual(expect.arrayContaining([CONTENT, TOOLS]));
      expect(messages).toHaveLength(2);
    });

    it.each([
      ['1.2.0', `@inherit ./base\n${other}`],
      ['1.2.0', `@use ./base\n${other}`],
      ['1.2.0', `@use ./base\n${only}`],
      ['1.7.0', `@use ./base\n${other}`],
      ['1.7.0', `${other}@inherit ./base\n`],
    ])(
      'should keep a sealed skill which the block does not name: %s %s',
      async (syntax, project) => {
        const { messages, skill: merged } = await resolveProject(files(syntax, project));

        expect(messages).toEqual([]);
        expect(merged).toMatchObject({ content: 'c', allowedTools: ['a'] });
      }
    );

    it.each(['1.2.0', '1.7.0'])('should compose a skill in its own file: %s', async (syntax) => {
      const base =
        '@skills {\n  s: { description: "d" content: "c" sealed: true }\n  @use ./phase\n}\n';
      const { messages, skill: merged } = await resolveProject(
        files(syntax, '@inherit ./base\n@skills { t: { description: "t" content: "t" } }\n', base)
      );

      expect(messages).toEqual([]);
      expect(merged).toMatchObject({ allowedTools: ['b'], sealed: true });
    });
  });
});
