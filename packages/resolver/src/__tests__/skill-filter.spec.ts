import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resolver } from '../resolver.js';
import type { BlockContent, MixedContent, ObjectContent, Value } from '@promptscript/core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const FIXTURES = resolve(__dirname, '__fixtures__', 'skill-filter');

function createResolver(): Resolver {
  return new Resolver({
    registryPath: resolve(__dirname, '__fixtures__', 'registry'),
    localPath: FIXTURES,
    cache: false,
  });
}

function getSkillNames(ast: {
  blocks: Array<{ name: string; content: { type: string } }>;
}): string[] {
  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');
  if (!skillsBlock || skillsBlock.content.type !== 'ObjectContent') {
    return [];
  }
  return Object.keys((skillsBlock.content as ObjectContent).properties);
}

describe('@use skill filtering integration', () => {
  it('should include only specified skills with includes filter', async () => {
    const resolver = createResolver();
    const result = await resolver.resolve(resolve(FIXTURES, 'project-includes.prs'));

    expect(result.errors).toHaveLength(0);
    expect(result.ast).toBeDefined();

    const skillNames = getSkillNames(result.ast!);
    expect(skillNames).toContain('alpha');
    expect(skillNames).toContain('gamma');
    expect(skillNames).not.toContain('beta');
  });

  it('should exclude specified skills with excludes filter', async () => {
    const resolver = createResolver();
    const result = await resolver.resolve(resolve(FIXTURES, 'project-excludes.prs'));

    expect(result.errors).toHaveLength(0);
    expect(result.ast).toBeDefined();

    const skillNames = getSkillNames(result.ast!);
    expect(skillNames).toContain('alpha');
    expect(skillNames).toContain('gamma');
    expect(skillNames).not.toContain('beta');
  });

  it('should not pass reserved params to bindParams', async () => {
    // source.prs has no @meta params — if includes/excludes leak to
    // bindParams, it throws UnknownParamError.
    const resolver = createResolver();
    const result = await resolver.resolve(resolve(FIXTURES, 'project-includes.prs'));

    expect(result.errors).toHaveLength(0);
  });

  it('should work combined with block-level only filter', async () => {
    const resolver = createResolver();
    const result = await resolver.resolve(resolve(FIXTURES, 'project-combined.prs'));

    expect(result.errors).toHaveLength(0);
    expect(result.ast).toBeDefined();

    // only: ["skills"] should keep only the skills block
    const blockNames = result.ast!.blocks.map((b) => b.name);
    expect(blockNames).toContain('skills');
    // No meta block in output (meta is separate from blocks)
    // source only has skills block, so only filter is redundant but harmless

    // includes: ["alpha"] should keep only alpha skill
    const skillNames = getSkillNames(result.ast!);
    expect(skillNames).toEqual(['alpha']);
  });
});

describe('@use options on a @skills block with a text', () => {
  async function skillsOf(use: string, note: string): Promise<BlockContent | undefined> {
    const dir = mkdtempSync(join(tmpdir(), 'prs-skill-filter-'));
    const meta = (id: string): string => `@meta { id: "${id}" syntax: "1.4.0" }\n`;
    writeFileSync(
      join(dir, 'lib.prs'),
      `${meta('lib')}@skills {\n${note}  a: { description: "A" }\n  b: { description: "B" }\n}\n`
    );
    writeFileSync(join(dir, 'project.prs'), `${meta('p')}${use}\n`);
    try {
      const resolver = new Resolver({ registryPath: dir, localPath: dir, cache: false });
      const result = await resolver.resolve(join(dir, 'project.prs'));
      expect(result.errors).toEqual([]);
      return result.ast?.blocks.find((b) => b.name === 'skills')?.content;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it.each([
    ['@use ./lib(includes: ["a"])', ['a']],
    ['@use ./lib(excludes: ["a"])', ['b']],
    ['@use ./lib into "packages/one"', ['a', 'b']],
  ])('applies %s as it does without the text', async (use, names) => {
    const plain = (await skillsOf(use, '')) as ObjectContent;
    const noted = (await skillsOf(use, '  """\n  Free note\n  """\n')) as MixedContent;

    expect(Object.keys(noted.properties)).toEqual(names);
    expect(noted.text?.value).toContain('Free note');
    expect(Object.keys(plain.properties)).toEqual(names);
    for (const name of names) {
      expect((noted.properties[name] as Record<string, Value>)['__outputDir']).toBe(
        (plain.properties[name] as Record<string, Value>)['__outputDir']
      );
    }
  });
});
