import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const PROJECT = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@skills {
  s: { description: "S" content: "Body" examples: { one: { input: "a" output: "b" } } }
}
`;

describe('a free text which @extend adds to the examples of a skill', () => {
  afterAll(removeTempProjects);

  it.each([
    ['examples', '', 'has text as "examples"'],
    ['examples.one', '', 'example "one" is text'],
    ['examples', 'two: { input: "c" output: "d" }', 'a text beside the named examples'],
    ['examples.one', 'output: "c"', 'example "one" has a text beside its fields'],
  ])('is warned about at skills.s.%s { text %s }', async (path, fields, message) => {
    const root = createTempProject({
      '.promptscript/project.prs': `${PROJECT}@extend skills.s.${path} {
  """
  NOTE
  """
  ${fields}
}
`,
    });

    const result = await createProjectCompiler(root, [{ name: 'codex' }]).compile(
      join(root, '.promptscript/project.prs')
    );

    expect(result.warnings.filter((warning) => warning.ruleId === 'PS023')).toEqual([
      expect.objectContaining({ message: expect.stringContaining(message) }),
    ]);
  });
});
