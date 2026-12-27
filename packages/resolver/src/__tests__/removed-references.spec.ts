import { blockBodyToContent, type Value } from '@promptscript/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDiskProject } from './disk-project.js';

const REMOVE = '@extend skills.r { references: ["!./a.md"] }\n';
const OVERRIDE = '@override skills.r.references { ["c.md"] }\n';

const skillFile = (references: string): string =>
  `---\nname: r\ndescription: R\nreferences: [${references}]\n---\n\nBody\n`;

describe('the references of a SKILL.md of the project after a base removed one', () => {
  const project = useDiskProject();

  beforeEach(async () => {
    await project.add('.promptscript/lib/r/SKILL.md', skillFile('a.md, b.md'));
    await project.add('.promptscript/lib/r/a.md', 'a');
    await project.add('.promptscript/lib/r/b.md', 'b');
    await project.add('.promptscript/skills/r/SKILL.md', skillFile('a.md, c.md'));
    await project.add('.promptscript/skills/r/a.md', 'own a');
    await project.add('.promptscript/skills/r/c.md', 'own c');
  });

  const referencesOf = async (change: string, entry: string): Promise<Value | undefined> => {
    await project.add(
      '.promptscript/base.prs',
      `@meta { id: "b" syntax: "1.7.0" }\n@use ./lib/r\n${change}`
    );
    const { canonicalAst } = await project.resolve(entry, '1.7.0');
    const block = canonicalAst.blocks.find(({ name }) => name === 'skills')!;
    const content = blockBodyToContent(block.body);
    const skills = content.type === 'ObjectContent' ? content.properties : {};
    return (skills['r'] as Record<string, Value>)['references'];
  };

  it.each([
    ['the base removes it', REMOVE, ''],
    ['the base overrides the list', OVERRIDE, ''],
    ['the project removes another one', REMOVE, '@extend skills.r { references: ["!b.md"] }\n'],
  ])('should have the own file when %s', async (_name, change, entry) => {
    const references = await referencesOf(change, `@inherit ./base\n${entry}`);

    expect(references).toEqual(expect.arrayContaining(['a.md', 'c.md']));
  });

  it.each([
    ['removes it', REMOVE],
    ['overrides the list', OVERRIDE],
  ])('should not have the own file when the project %s too', async (_name, entry) => {
    const references = await referencesOf(REMOVE, `@inherit ./base\n${entry}`);

    expect(references).toEqual(['c.md']);
  });
});
