import type { CanonicalBlock, Value } from '@promptscript/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDiskProject } from './disk-project.js';

const skill = (name: string): string =>
  `---\nname: ${name}\ndescription: From ${name}\n---\n\nBody of ${name}\n`;
const TEXT = '  """\n  Text\n  """\n';
const DECLARED = '  a: { description: "A" }\n';

describe('a @skills block with a text', () => {
  const project = useDiskProject();

  const skillsOf = async (source: string, syntax = '1.4.0'): Promise<CanonicalBlock[]> => {
    const result = await project.resolve(source, syntax);
    return result.canonicalAst.blocks.filter((block) => block.name === 'skills') ?? [];
  };
  const parts = (block: CanonicalBlock) => {
    const content = block.content as {
      text?: { value: string };
      value?: string;
      properties?: Record<string, Record<string, Value>>;
    };
    return {
      text: content.text?.value ?? content.value,
      skills: content.properties ?? {},
      entries: block.body?.entries ?? [],
    };
  };

  beforeEach(async () => {
    await project.add('.promptscript/skills/a/SKILL.md', skill('a'));
    await project.add('.promptscript/skills/z/SKILL.md', skill('z'));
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
    expect(Object.keys(parts(block!).skills).sort()).toEqual(['a', 'items', 'z']);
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

describe('the sources of the skills of a @skills block with a text', () => {
  const project = useDiskProject();
  const BLOCK = '  a: { description: "A" content: """c""" }\n';

  it.each(['1.0.0', '1.6.0'])(
    'names the file which declares a skill, syntax %s',
    async (syntax) => {
      const layer = await project.add(
        '.promptscript/layer.prs',
        `@meta { id: "l" syntax: "${syntax}" }\n@skills {\n  """\n  Text\n  """\n${BLOCK}}\n`
      );

      const result = await project.resolve('@use ./layer', syntax);

      const block = result.canonicalAst.blocks.find((candidate) => candidate.name === 'skills');
      expect(block?.content).toMatchObject({ properties: { a: { __baseSource: layer } } });
    }
  );

  it.each(['1.0.0', '1.6.0'])(
    'has the composed skills in the provenance, syntax %s',
    async (syntax) => {
      await project.add(
        '.promptscript/phase.prs',
        `@meta { id: "h" syntax: "${syntax}" }\n@skills { phase: { description: "p" content: "Phase" } }\n`
      );
      const composed = async (text: string): Promise<string[]> => {
        const result = await project.resolve(`@skills {\n${text}${BLOCK}  @use ./phase\n}`, syntax);
        return result.provenance.entries
          .filter((entry) => entry.history.some((step) => step.operation === 'compose'))
          .map((entry) => entry.path);
      };

      const plain = await composed('');

      expect(plain).toContain('skills.a.content');
      expect(await composed('  """\n  Text\n  """\n')).toEqual(plain);
    }
  );
});
