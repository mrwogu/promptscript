import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const SKILL_MD =
  '---\nname: review\ndescription: Review\nreferences:\n  - a.md\n---\n\nReview the code.\n';

describe('references of a phase in a skill with a SKILL.md', () => {
  afterEach(removeTempProjects);

  it.each([
    ['imported from a folder', 'lib/review', '@use ./lib/review\n'],
    ['of the project', '.promptscript/skills/review', '@skills { review: {} }\n'],
  ])('should check the path of the phase: a skill %s', async (_name, folder, statement) => {
    const root = createTempProject({
      [`${folder}/SKILL.md`]: SKILL_MD,
      [`${folder}/a.md`]: 'a',
      'ph.prs': `${META}@skills { ph: { description: "p" content: "p" references: ["../out.md"] } }\n`,
      'project.prs': `${META}${statement}@extend skills {\n  @use ./ph\n}\n`,
    });

    const { errors } = await createProjectCompiler(root, ['claude']).compile(
      join(root, 'project.prs')
    );

    expect(errors.map(({ message }) => message)).toContainEqual(
      expect.stringContaining('Unsafe reference in skill "review": "../out.md"')
    );
  });
});
