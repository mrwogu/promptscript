import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Block, Value } from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const skill = (name: string): string =>
  `---\nname: ${name}\ndescription: From ${name}\n---\n\nBody of ${name}\n`;
const TEXT = '  """\n  Text\n  """\n';
const DECLARED = '  a: { description: "A" }\n';

describe('a @skills block with a text', () => {
  let dir: string;

  const add = async (file: string, content: string): Promise<string> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
    return join(dir, file);
  };
  const skillsOf = async (source: string, syntax = '1.4.0'): Promise<Block[]> => {
    const entry = await add(
      '.promptscript/project.prs',
      `@meta { id: "p" syntax: "${syntax}" }\n${source}\n`
    );
    const resolver = new Resolver({
      registryPath: join(dir, 'registry'),
      localPath: join(dir, '.promptscript'),
    });
    const result = await resolver.resolve(entry);
    expect(result.errors.map((error) => error.message)).toEqual([]);
    return result.ast?.blocks.filter((block) => block.name === 'skills') ?? [];
  };
  const parts = (block: Block) => {
    const content = block.content as {
      text?: { value: string };
      value?: string;
      properties?: Record<string, Record<string, Value>>;
    };
    return {
      text: content.text?.value ?? content.value,
      skills: content.properties ?? {},
      entries: block.canonicalBody?.entries ?? [],
    };
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'prs-skills-text-'));
    await add('.promptscript/skills/a/SKILL.md', skill('a'));
    await add('.promptscript/skills/z/SKILL.md', skill('z'));
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it.each(['1.4.0', '1.6.0'])(
    'keeps its text and entries and loads SKILL.md with syntax %s',
    async (syntax) => {
      const [block, ...others] = await skillsOf(`@skills {\n${TEXT}${DECLARED}}`, syntax);
      const { text, skills, entries } = parts(block!);

      expect(others).toEqual([]);
      expect(text).toContain('Text');
      expect(Object.keys(skills)).toEqual(['a', 'z']);
      expect(skills['a']?.['description']).toBe('A');
      expect(skills['a']?.['content']).toMatchObject({ value: 'Body of a' });
      expect(skills['z']?.['content']).toMatchObject({ value: 'Body of z' });
      expect(entries.map((entry) => entry.type)).toEqual(['TextEntry', 'FieldEntry', 'FieldEntry']);
      expect(entries[0]?.loc).toMatchObject({ line: 4 });
      expect(entries[1]?.loc).toMatchObject({ line: 6 });
    }
  );

  it('keeps a text which stands alone', async () => {
    const [block] = await skillsOf(`@skills {\n${TEXT}}`);
    const { text, skills } = parts(block!);

    expect(text).toContain('Text');
    expect(Object.keys(skills)).toEqual(['a', 'z']);
  });

  it('keeps a list which stands alone', async () => {
    const [block, ...others] = await skillsOf('@skills {\n  - "item"\n}', '1.6.0');

    expect(others).toEqual([]);
    expect(block?.content).toMatchObject({ properties: { items: ['item'] } });
    expect(Object.keys(parts(block!).skills)).toEqual(['items', 'a', 'z']);
  });

  it.each([`${TEXT}${DECLARED}`, TEXT])(
    'takes an @extend of a found skill in the same block',
    async (body) => {
      const [block, ...others] = await skillsOf(
        `@skills {\n${body}}\n@extend skills.z { description: "Extended" }`
      );
      const { text, skills } = parts(block!);

      expect(others).toEqual([]);
      expect(text).toContain('Text');
      expect(skills['z']?.['description']).toBe('Extended');
    }
  );
});
