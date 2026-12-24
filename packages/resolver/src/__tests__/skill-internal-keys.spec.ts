import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Logger, type Value } from '@promptscript/core';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const BASE = `${META}\n@skills { s: { description: "d" content: """BODY""" } }`;

describe('internal keys of a skill in a file', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-internal-keys-'));
    writeFileSync(join(root, 'base.prs'), BASE);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  async function resolve(
    source: string,
    name = 'project.prs'
  ): Promise<{ skills: Record<string, Record<string, Value>>; warnings: string[] }> {
    const logger: Logger = { warn: vi.fn(), verbose: vi.fn(), debug: vi.fn() };
    writeFileSync(join(root, name), `${META}\n${source}\n`);
    const resolver = new Resolver({ registryPath: root, localPath: root, logger });
    const { ast, errors } = await resolver.resolve(join(root, name));
    expect(errors).toEqual([]);
    const block = ast?.blocks.find((candidate) => candidate.name === 'skills');
    return {
      skills: (block?.content as unknown as { properties: never }).properties,
      warnings: vi.mocked(logger.warn).mock.calls.map(([message]) => String(message)),
    };
  }

  it.each([
    ['a plain block', '@skills { s: { description: "d"\n__outputDir: "other" } }'],
    ['@extend of the block', '@inherit ./base\n@extend skills { s: {\n__outputDir: "other" } }'],
    ['@extend of a skill', '@inherit ./base\n@extend skills.s {\n__outputDir: "other" }'],
    ['@extend by path', '@inherit ./base\n@extend skills.s.__outputDir { """other""" }'],
    [
      '@override of the block',
      '@inherit ./base\n@override skills { s: {\n__outputDir: "other" } }',
    ],
    ['@override of a skill', '@inherit ./base\n@override skills.s {\n__outputDir: "other" }'],
    ['@override by path', '@inherit ./base\n@override skills.s.__outputDir { """other""" }'],
    ['a path below the key', '@inherit ./base\n@extend skills.s.__outputDir.a { b: "c" }'],
    ['an alias', '@use ./base as b\n@override b.skills.s.__outputDir { """other""" }'],
  ])('should ignore the key and warn in %s', async (_name, source) => {
    // Act
    const { skills, warnings } = await resolve(source);

    // Assert
    expect(skills['s']).toBeDefined();
    expect(skills['s']).not.toHaveProperty('__outputDir');
    expect(warnings.filter((message) => message.includes('__outputDir'))).toEqual([
      expect.stringMatching(/^The key "__outputDir" at .*project\.prs:[34] is ignored\./),
    ]);
  });

  it('should keep the source of the base when an @override writes it', async () => {
    // Act
    const { skills } = await resolve(
      '@inherit ./base\n@override skills.s.__baseSource { """other""" }'
    );

    // Assert
    expect(skills['s']!['__baseSource']).toBe(join(root, 'base.prs'));
  });

  it('should keep the rest of the skill as it is without the key', async () => {
    // Arrange
    const skill = (key: string): string =>
      `@skills { s: { description: "d" ${key}\ncontent: """BODY"""\nreferences: ["a.md"] } }`;

    // Act
    const [withKey, without] = [
      await resolve(skill('__x: "1"')),
      await resolve(skill(' '.repeat(8))),
    ];

    // Assert
    expect(withKey.skills).toEqual(without.skills);
    expect(without.warnings).toEqual([]);
  });

  it('should keep such keys below a property, in skill names and in other blocks', async () => {
    // Act
    const { skills, warnings } = await resolve(
      '@skills { __s: { description: "d" metadata: { __x: "1" } } }\n@context { __c: "1" }'
    );

    // Assert
    expect(skills['__s']).toMatchObject({ metadata: { __x: '1' } });
    expect(warnings).toEqual([]);
  });

  it('should ignore the key in a Markdown file with PromptScript', async () => {
    // Act
    const { skills, warnings } = await resolve(
      '@identity { """I""" }\n@skills { s: { description: "d" __outputDir: "other" } }',
      'project.md'
    );

    // Assert
    expect(skills['s']).not.toHaveProperty('__outputDir');
    expect(warnings).toHaveLength(1);
  });
});
