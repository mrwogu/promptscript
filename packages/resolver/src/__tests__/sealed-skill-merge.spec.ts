import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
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
    for (const [name, text] of Object.entries(files)) await writeFile(join(root, name), text);
    const resolver = new Resolver({ registryPath: root, projectRoot: root, localPath: root });
    const { ast, errors } = await resolver.resolve(join(root, 'project.prs'));
    const content = ast?.blocks.find(({ name }) => name === 'skills')?.content;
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
});
