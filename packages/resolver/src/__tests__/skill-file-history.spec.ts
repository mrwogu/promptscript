import { describe, expect, it } from 'vitest';
import { blockEntry, useSkillProject } from './skill-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const FILE = '.promptscript/skills/s/SKILL.md';

describe('what a SKILL.md of the project changes in a skill', () => {
  const project = useSkillProject();

  async function changes(
    fields: string,
    file: string,
    others: Record<string, string> = {}
  ): Promise<{ errors: string[]; properties: unknown[] }> {
    const { ast, errors } = await project.resolve({
      'project.prs': `${META}@skills {\n  s: { description: "d" ${fields} }\n}\n`,
      [FILE]: file,
      ...others,
    });
    const trace = blockEntry(ast, 'skills', 's')['__layerTrace'] ?? [];
    return { errors, properties: (trace as { property: string }[]).map((e) => e.property) };
  }

  const skillFile = (keys: string, body: string): string =>
    `---\nname: s\ndescription: d\n${keys}---\n${body}`;

  it('does not count a file which the skill lists already', async () => {
    const guide = { '.promptscript/skills/s/guide.md': 'text', 'guide.md': 'text' };
    const fields = 'content: "c" references: ["./guide.md"]';

    expect((await changes(fields, skillFile('', 'c\n'), guide)).properties).toEqual([]);
    expect(
      (await changes(fields, skillFile('', 'c\n'), { ...guide, 'guide.md': 'other' })).properties
    ).toEqual(['references']);
  });

  it('never compares a listed file outside of the folder of the skill', async () => {
    const files = { 'project/../guide.md': 'text', '.promptscript/skills/s/guide.md': 'text' };

    const { properties } = await changes(
      'content: "c" references: ["../guide.md"]',
      skillFile('', 'c\n'),
      files
    );

    expect(properties).toEqual(['references']);
  });

  it('counts no parameter of a file for a skill without any text', async () => {
    const params = 'params:\n  team:\n    type: string\n    default: core\n';

    expect((await changes('', skillFile(params, ''))).properties).not.toContain('content');
    expect(
      (await changes('content: "for {{team}}"', skillFile(params, 'for {{team}}\n'))).properties
    ).toEqual(['content']);
  });
});
