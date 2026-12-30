import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const PROJECT = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@agents { reviewer: { description: "Reviews" content: "Review." } }
@shortcuts { check: { description: "Checks" prompt: true content: "Check." } }
`;

describe('a text and fields which @extend adds to one definition', () => {
  afterAll(removeTempProjects);

  it.each([
    ['agents.reviewer', 'object'],
    ['shortcuts.check', 'string or object'],
  ])('fails at %s', async (path, expected) => {
    const root = createTempProject({
      '.promptscript/project.prs': `${PROJECT}@extend ${path} {
  """
  NOTE
  """
  description: "Changed"
}
`,
    });

    const result = await createProjectCompiler(root, [{ name: 'claude' }]).compile(
      join(root, '.promptscript/project.prs')
    );

    const [block, name] = path.split('.');
    expect(result.success).toBe(false);
    expect(result.errors.map((error) => error.message)).toEqual([
      `@${block} entry "${name}" uses unsupported mixed content; expected ${expected}.`,
    ]);
  });

  it('fails when @extend replaces an agent with a text', async () => {
    const root = createTempProject({
      '.promptscript/project.prs': `${PROJECT}@extend agents.reviewer {
  """
  NOTE
  """
}
`,
    });

    const result = await createProjectCompiler(root, [{ name: 'claude' }]).compile(
      join(root, '.promptscript/project.prs')
    );

    expect(result.errors.map((error) => error.message)).toEqual([
      expect.stringContaining('@agents entry "reviewer" has unsupported'),
    ]);
  });

  const text = '"""\n  NOTE\n  """';

  it.each([
    ['by path, a text', `@extend agents.reviewer {\n  ${text}\n}`],
    ['by path, a text and fields', `@extend agents.reviewer {\n  ${text}\n  description: "x"\n}`],
    ['by name, a text', `@extend agents {\n  reviewer: ${text}\n}`],
  ])('names the file of the @extend of an imported agent: %s', async (_case, extension) => {
    const root = createTempProject({
      '.promptscript/base.prs': `@meta { id: "b" syntax: "1.6.0" }
@agents { reviewer: { description: "Reviews" content: "Review." } }
`,
      '.promptscript/project.prs': `@meta { id: "p" syntax: "1.6.0" }
@use ./base
${extension}
`,
    });

    const result = await createProjectCompiler(root, [{ name: 'claude' }]).compile(
      join(root, '.promptscript/project.prs')
    );

    expect(result.errors.map((error) => error.location?.file)).toEqual([
      join(root, '.promptscript/project.prs'),
    ]);
  });
});
