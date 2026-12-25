import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const SKILL = `---
name: review
description: Review {{language}}
params:
  language:
    type: string
---

BODY {{language}} end.
`;

afterEach(removeTempProjects);

describe('an argument for a skill which is imported', () => {
  it.each([
    ['a folder, given by @extend', './lib/review', '@extend skills.review { language: "go" }'],
    [
      'a folder, given by @extend in params',
      './lib/review',
      '@extend skills.review { params: { language: "go" } }',
    ],
    ['a folder, given in @skills', './lib/review', '@skills { review: { language: "go" } }'],
    [
      'a file, given by @extend',
      './lib/review/SKILL.md',
      '@extend skills.review { language: "go" }',
    ],
  ])('fills the description and the body of the output: %s', async (_name, path, given) => {
    const root = createTempProject({
      'lib/review/SKILL.md': SKILL,
      'project.prs': `@meta { id: "t" syntax: "1.7.0" }\n@use ${path}\n${given}\n`,
    });

    const result = await createProjectCompiler(root, ['claude']).compile(join(root, 'project.prs'));

    expect(result.errors).toEqual([]);
    const output = result.outputs.get('.claude/skills/review/SKILL.md')!.content;
    expect(output).toContain('description: Review go\n');
    expect(output).toContain('BODY go end.');
  });
});
