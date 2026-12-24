import { join } from 'node:path';
import type { CompileResult } from '../types.js';
import { afterAll, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const PROJECT = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
@skills {
  s: { description: "S" content: "Body" examples: { one: { input: "a" output: "b" } } }
}
@examples { first: { input: "e" output: "f" } }
@prompts {
  reply: {
    description: "Reply"
    model: { ref: "claude-sonnet-4-6" }
    compose: ["examples"]
    system: "Own."
    user: "Hi"
  }
}
`;

describe('a free text which @extend adds to the examples of a skill', () => {
  afterAll(removeTempProjects);

  async function compile(source: string, target: string): Promise<CompileResult> {
    const root = createTempProject({ '.promptscript/project.prs': source });
    return createProjectCompiler(root, [{ name: target }]).compile(
      join(root, '.promptscript/project.prs')
    );
  }

  const extend = (path: string, fields: string): string => `@extend ${path} {
  """
  NOTE
  """
  ${fields}
}
`;

  const examplesFindings = (result: CompileResult): string[] =>
    result.warnings.filter((w) => w.ruleId === 'PS023').map((w) => w.message);

  const printed = (result: CompileResult): string =>
    [...result.outputs.values()].map((output) => output.content).join('\n');

  it.each([
    ['examples', 'has text as "examples"'],
    ['examples.one', 'example "one" is text'],
  ])('warns that a text alone replaces skills.s.%s', async (path, message) => {
    const target = `skills.s.${path}`;

    const result = await compile(`${PROJECT}${extend(target, '')}`, 'codex');

    expect(examplesFindings(result)).toEqual([expect.stringContaining(message)]);
  });

  it.each([
    [
      'skills.s.examples',
      'two: { input: "c" output: "d" }',
      'codex',
      ['Example: one', 'Example: two'],
    ],
    ['skills.s.examples.one', 'output: "changed"', 'claude', ['Example: one', 'changed']],
    ['examples.first', 'output: "changed"', 'claude', ['Example: first', 'changed']],
    ['examples.first', 'output: "changed"', 'prompt-text', ['Example: first', 'changed']],
  ])(
    'prints the fields of %s and warns that the text is not (%s, %s)',
    async (path, fields, target, expected) => {
      const result = await compile(`${PROJECT}${extend(path, fields)}`, target);

      expect(examplesFindings(result)).toEqual([
        expect.stringContaining('and the text is not printed.'),
      ]);
      for (const part of expected) expect(printed(result)).toContain(part);
      expect(printed(result)).not.toContain('NOTE');
    }
  );

  const SOURCE = `@meta { id: "p" syntax: "1.6.0" }
@identity { """Dev.""" }
`;
  const NOTE = '"""NOTE"""';

  it.each([
    [
      'an example',
      `@examples {
  one: {
    input: "a"
    output: ""
  }
}
@extend examples.one {
  ${NOTE}
  description: "D"
}`,
      [9, 6],
    ],
    [
      'the examples of a skill',
      `@skills {
  s: {
    description: "S"
    content: "Body"
    examples: {
      one: { input: "a" output: "" }
    }
  }
}
@extend skills.s.examples {
  ${NOTE}
  two: { input: "c" output: "d" }
}`,
      [12, 8],
    ],
    [
      'the @examples block',
      `@examples {
  ${NOTE}
  one: {
    input: "a"
    output: ""
  }
}`,
      [4, 7],
    ],
  ])('names the line of the field of %s, next to a text', async (_name, body, lines) => {
    const result = await compile(`${SOURCE}${body}\n`, 'claude');

    const found = result.warnings.filter((w) => w.ruleId === 'PS023');
    expect(found.map((w) => w.location?.line)).toEqual(lines);
  });
});
