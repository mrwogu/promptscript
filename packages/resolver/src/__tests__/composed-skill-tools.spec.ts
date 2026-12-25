import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockBodyToContent, noopLogger, type Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const PHASES = {
  'one.prs':
    '@skills { one: { description: "1" content: "1" allowedTools: ["T1"] references: ["./1.md"] } }\n',
  'two.prs': '@skills { two: { description: "2" content: "2" allowedTools: ["T2", "Read"] } }\n',
  'plain.prs': '@skills { plain: { description: "3" content: "3" } }\n',
};
const WITH_TOOLS = 'allowed-tools:\n  - Read\nreferences:\n  - ./own.md\n';
const block = (skill: string, ...phases: string[]): string =>
  `@skills {\n  disk: { ${skill} }\n${phases.map((name) => `  @use ./${name}\n`).join('')}}\n`;

describe.each(['1.2.0', '1.7.0'])('phases and the lists of a SKILL.md, syntax %s', (syntax) => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-composed-tools-')));
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const skillOf = async (
    files: Record<string, string>,
    frontmatter = WITH_TOOLS
  ): Promise<{ skill: Record<string, Value>; tools: string | undefined }> => {
    const sources = Object.entries({ ...PHASES, ...files }).map(([name, text]) => [
      name,
      `@meta { id: "t" syntax: "${syntax}" }\n${text}`,
    ]);
    const skillFiles = [
      ['skills/disk/SKILL.md', `---\nname: disk\ndescription: d\n${frontmatter}---\n\nBody\n`],
      ['skills/disk/own.md', 'Own\n'],
    ];
    for (const [name, text] of [...sources, ...skillFiles] as [string, string][]) {
      const path = join(root, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, text);
    }
    const warn = vi.fn();
    const resolver = new Resolver({
      registryPath: join(root, 'registry'),
      projectRoot: root,
      localPath: root,
      logger: { ...noopLogger, warn },
    });

    const { canonicalAst, errors } = await resolver.resolve(join(root, 'project.prs'));

    expect(errors).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
    const block = canonicalAst?.blocks.find(({ name }) => name === 'skills');
    const content = block && blockBodyToContent(block.body);
    const skills = content?.type === 'ObjectContent' ? content.properties : {};
    const skill = skills['disk'] as Record<string, Value>;
    expect(skill).not.toHaveProperty('__phaseTools');
    const tools = /allowed-tools:\n((?: {2}- .*\n?)*)/.exec(String(skill['__rawFrontmatter']));
    return { skill, tools: tools?.[1]?.replaceAll(/[-\s"]+/g, ' ').trim() };
  };

  it.each<[string, Record<string, string>, string[]]>([
    ['one phase', { 'project.prs': block('', 'one') }, ['Read', 'T1']],
    ['two phases', { 'project.prs': block('', 'one', 'two') }, ['Read', 'T1', 'T2']],
    ['a phase without tools', { 'project.prs': block('', 'plain') }, ['Read']],
    [
      'tools of the .prs file',
      { 'project.prs': block('allowedTools: ["Own"]', 'one') },
      ['Own', 'T1'],
    ],
    [
      'phases of a parent',
      { 'base.prs': block('', 'one'), 'project.prs': '@inherit ./base\n' },
      ['Read', 'T1'],
    ],
    [
      'phases in two layers',
      { 'base.prs': block('', 'one'), 'project.prs': `@inherit ./base\n${block('', 'two')}` },
      ['Read', 'T1', 'T2'],
    ],
    [
      'tools which an extend replaces',
      { 'project.prs': `${block('', 'one')}@extend skills.disk { allowedTools: ["New"] }\n` },
      ['New'],
    ],
  ])('should join the tools: %s', async (_name, files, expected) => {
    const { skill, tools } = await skillOf(files);

    expect(skill['allowedTools']).toEqual(expected);
    expect(tools).toBe(expected.join(' '));
  });

  it('should write the tools of phases when the file has none', async () => {
    const { skill, tools } = await skillOf({ 'project.prs': block('', 'one') }, '');

    expect(skill['allowedTools']).toEqual(['T1']);
    expect(tools).toBe('T1');
  });

  it('should join the references', async () => {
    const { skill } = await skillOf({ 'project.prs': block('', 'one') });

    expect(skill['references']).toEqual(['own.md', './1.md']);
  });

  it('should leave the frontmatter of a skill without phases', async () => {
    const { skill, tools } = await skillOf({ 'project.prs': '@skills { disk: {} }\n' });

    expect(skill['allowedTools']).toEqual(['Read']);
    expect(tools).toBe('Read');
  });
});
