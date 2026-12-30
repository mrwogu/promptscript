import { describe, expect, it } from 'vitest';
import { findReplacedSkillFiles } from '../block-import.js';
import type { Program, Value } from '../types/index.js';

const LOC = { file: '/work/project.prs', line: 1, column: 1 };

function program(skills: Record<string, Value>): Program {
  return {
    type: 'Program',
    uses: [],
    extends: [],
    loc: LOC,
    blocks: [
      {
        type: 'Block',
        name: 'skills',
        content: { type: 'ObjectContent', properties: skills, loc: LOC },
        loc: LOC,
      },
    ],
  };
}

const body = (file: string, value = 'Body'): Value => ({
  type: 'TextContent',
  value,
  loc: { file, line: 1, column: 1 },
});

describe('findReplacedSkillFiles', () => {
  const imported = program({ x: { content: body('/work/a/SKILL.md') } });

  it('names a skill which two SKILL.md files define differently', () => {
    const parent = program({ x: { content: body('/work/b/SKILL.md', 'Other') } });

    expect(findReplacedSkillFiles(imported, parent)).toEqual(['x']);
  });

  it('knows a SKILL.md by its frontmatter too', () => {
    const own = program({ x: { __rawFrontmatter: 'name: x', description: 'A' } });
    const parent = program({ x: { __rawFrontmatter: 'name: x', description: 'B' } });

    expect(findReplacedSkillFiles(own, parent)).toEqual(['x']);
  });

  it.each<[string, Value]>([
    ['a skill of a .prs file', { content: body('/work/base.prs', 'Other') }],
    ['a skill without a body', { description: 'Other' }],
    ['a value which is no skill', 'Other'],
  ])('leaves %s alone', (_what, skill) => {
    expect(findReplacedSkillFiles(imported, program({ x: skill }))).toEqual([]);
  });
});
