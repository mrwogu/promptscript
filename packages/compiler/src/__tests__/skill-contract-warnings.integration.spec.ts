import { afterEach, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

/** The PS4005 warnings and the skill file of a `SKILL.md` skill with one input `m`. */
async function compile(native: string, prs: string): Promise<{ file: string; warnings: string[] }> {
  const skills = prs && `@skills { reporter: { inputs: { m: ${prs} } } }`;
  const root = createTempProject({
    '.promptscript/skills/reporter/SKILL.md': `---\nname: reporter\ndescription: Reports\ninputs:\n  m:\n    ${native}\n---\nBody.\n`,
    '.promptscript/project.prs': `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${skills}\n`,
  });
  const compiler = createProjectCompiler(root, ['claude']);
  const result = await compiler.compile(join(root, '.promptscript/project.prs'));
  expect(result.errors).toEqual([]);
  return {
    file: result.outputs.get('.claude/skills/reporter/SKILL.md')!.content,
    warnings: result.warnings.filter(({ ruleId }) => ruleId === 'PS4005').map((w) => w.message),
  };
}

afterEach(removeTempProjects);

describe('PS4005 for a contract which the skill file holds', () => {
  it.each([
    [
      'a map which looks like a text node',
      'default: {type: TextContent, value: x}',
      '',
      'value: x',
    ],
    ['a text block in a map', 'default: hi', '{ default: { message: """hello""" } }', 'hello'],
    ['text blocks in a list', 'type: string', '{ default: ["""a""", """b"""] }', '- "b"'],
    ['a placeholder as description', 'description: old', '{ description: {{text}} }', '{{text}}'],
    ['a placeholder as default', 'type: string', '{ default: {{text}} }', '{{text}}'],
    ['an enum type', 'type: string', '{ type: enum("a", "b") }', 'enum'],
  ])('is not reported for %s', async (_name, native, prs, written) => {
    const { file, warnings } = await compile(native, prs);

    expect(file).toContain(written);
    expect(warnings).toEqual([]);
  });
});
