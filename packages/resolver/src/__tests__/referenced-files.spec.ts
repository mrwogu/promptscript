import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { blockBodyToContent, noopLogger, type Block, type Value } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withReferencedFiles } from '../referenced-files.js';
import { useDiskProject } from './disk-project.js';

const listing = (path: string): string =>
  `@skills { r: { description: "R" content: "C" references: ["${path}"] } }\n`;

describe('the files in the references of a skill in .prs files', () => {
  const project = useDiskProject();

  const base = (source: string): Promise<string> =>
    project.add('.promptscript/lib/base.prs', `@meta { id: "b" syntax: "1.7.0" }\n${source}`);

  it.each([
    [
      'in one list',
      '@skills { r: { description: "R" content: "C" references: ["a.md", "a.md"] } }',
    ],
    ['by an @extend too', `${listing('a.md')}@extend skills.r { references: ["a.md"] }`],
  ])('should be loaded once for a path which is listed twice %s', async (_name, source) => {
    await project.add('.promptscript/a.md', 'a');

    const { canonicalAst } = await project.resolve(source, '1.7.0');

    const block = canonicalAst.blocks.find(({ name }) => name === 'skills')!;
    const content = blockBodyToContent(block.body);
    const skills = content.type === 'ObjectContent' ? content.properties : {};
    expect(skills['r']).toMatchObject({ resources: [{ relativePath: 'a.md', content: 'a' }] });
  });

  it('should not look for a file of a `!` entry outside of an @extend', async () => {
    await project.add('.promptscript/a.md', 'a');

    const { canonicalAst } = await project.resolve(listing('!old.md", "a.md'), '1.7.0');

    const block = canonicalAst.blocks.find(({ name }) => name === 'skills')!;
    const content = blockBodyToContent(block.body);
    const skills = content.type === 'ObjectContent' ? content.properties : {};
    expect(skills['r']).toMatchObject({
      references: ['!old.md', 'a.md'],
      resources: [{ relativePath: 'a.md' }],
    });
  });

  it('should be an error when the output has a file and a folder at one path', async () => {
    await base(listing('x.md'));
    await project.add('.promptscript/lib/x.md', 'x');
    await project.add('.promptscript/x.md/b.md', 'b');

    await expect(
      project.resolve(
        '@inherit ./lib/base\n@extend skills.r { references: ["x.md/b.md"] }',
        '1.7.0'
      )
    ).rejects.toThrow('needs a file and a folder at the same output path');
  });

  it('should be an error when two .prs files list one path with other files', async () => {
    await base(listing('a.md'));
    await project.add('.promptscript/lib/a.md', 'of the base');
    await project.add('.promptscript/a.md', 'of the project');

    await expect(
      project.resolve('@inherit ./lib/base\n@extend skills.r { references: ["a.md"] }', '1.7.0')
    ).rejects.toThrow('has two different files for the output path "a.md"');
  });

  it('should not have the path of the generated file', async () => {
    await project.add('.promptscript/SKILL.md', 'x');

    await expect(project.resolve(listing('SKILL.md'), '1.7.0')).rejects.toThrow(
      'has the path of the generated SKILL.md'
    );
  });
});

describe('withReferencedFiles', () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'prs-referenced-files-'));
    await writeFile(join(root, 'a.md'), 'a');
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  const filesOf = async (
    skill: Value
  ): Promise<{ resources: unknown; errors: string[]; lines: (string | undefined)[] }> => {
    const loc = { file: join(root, 'project.prs'), line: 3, column: 1 };
    const block: Block = {
      type: 'Block',
      name: 'skills',
      content: { type: 'ObjectContent', properties: { r: skill }, loc },
      loc,
    };
    const ast = { type: 'Program' as const, uses: [], blocks: [block], extends: [], loc };
    const result = await withReferencedFiles(ast, root, noopLogger);
    const { content } = result.ast.blocks[0]!;
    const { r } = (content as { properties: Record<string, Value> }).properties;
    return {
      resources: (r as Record<string, Value>)['resources'],
      errors: result.errors.map(({ message }) => message),
      lines: result.errors.map(({ location }) => location?.file),
    };
  };
  const resource = (relativePath: string, content = 'x'): Value => ({ relativePath, content });

  it('should add the file after the ones which the skill has', async () => {
    const own = ['a text', { relativePath: 1 }, resource('b.md')];

    const { resources, errors } = await filesOf({ references: ['a.md'], resources: own });

    expect(errors).toEqual([]);
    expect(resources).toEqual([...own, expect.objectContaining({ relativePath: 'a.md' })]);
  });

  it('should take a file which the skill already has', async () => {
    const own = [resource('b.md')];

    expect(await filesOf({ references: ['b.md'], resources: own })).toMatchObject({
      resources: own,
      errors: [],
    });
  });

  it('should be an error when the skill has another file for the path', async () => {
    const { errors } = await filesOf({ references: ['a.md'], resources: [resource('a.md')] });

    expect(errors).toEqual([expect.stringContaining('a.md and a.md. Rename one of them')]);
  });

  it('should place an error in the file which lists the path', async () => {
    const other = join(root, 'other.prs');

    const { errors, lines } = await filesOf({
      references: ['no.md'],
      __referenceSources: { 'no.md': other },
    });

    expect(errors).toHaveLength(1);
    expect(lines).toEqual([other]);
  });

  it.each<[string, Record<string, Value>, string]>([
    [
      'a list with too many files',
      { references: Array.from({ length: 101 }, (_, index) => `${index}.md`) },
      'Too many reference files (101, max 100)',
    ],
    [
      'too many files',
      {
        references: ['a.md'],
        resources: Array.from({ length: 100 }, (_, index) => resource(`${index}.md`)),
      },
      'Too many skill resource files (max 100)',
    ],
    [
      'files which are too large together',
      { references: ['a.md'], resources: [resource('b.md', 'x'.repeat(10_485_760))] },
      'Total skill resource size exceeds 10MB limit',
    ],
  ])('should be an error for %s', async (_name, skill, message) => {
    expect((await filesOf(skill)).errors).toEqual([message]);
  });
});
