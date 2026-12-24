import { afterEach, describe, expect, it } from 'vitest';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

const SOURCE = `@meta { id: "examples-values" syntax: "1.2.0" }
@identity { """You are a dev.""" }
@examples {
  good: { input: 0 output: false }
  bad: {
    input: { a: "1" }
    output: ["o", "p"]
  }
}
@skills {
  demo: {
    description: "Demo"
    examples: {
      nested: {
        input: "in"
        output: { b: "2" }
      }
      empty: { input: "in" output: "" }
      plain: "text"
    }
  }
}
`;
const BASE = `@meta { id: "base" syntax: "1.2.0" }
@examples {
  inherited: {
    input: "in"
    output: { c: "3" }
  }
  incomplete: {
    input: "in"
  }
}
@skills {
  listed: {
    description: "d"
    content: "c"
    examples: ["a", "b"]
  }
  nested: {
    description: "d"
    examples: {
      partial: { output: "out" }
    }
  }
}
`;

afterEach(removeTempProjects);

async function compile(files: Record<string, string>) {
  const root = createTempProject(files);
  const compiler = createProjectCompiler(root, [{ name: 'claude' }]);
  const result = await compiler.compile(`${root}/.promptscript/project.prs`);
  const warnings = result.warnings
    .filter(({ ruleId }) => ruleId === 'PS023')
    .map(({ message, location }) => ({
      message,
      at: `${location?.file.split('/').at(-1)}:${location?.line}`,
    }));
  const output = [...result.outputs.values()].map((file) => file.content).join('\n');
  return { success: result.success, warnings, output };
}

describe('an example with a value that is not text', () => {
  it('gives a warning at the field and still compiles', async () => {
    const { success, warnings } = await compile({ '.promptscript/project.prs': SOURCE });

    expect(success).toBe(true);
    expect(warnings).toEqual([
      {
        message: 'Example "bad" has an object as "input", but it must be text.',
        at: 'project.prs:6',
      },
      {
        message: 'Example "bad" has a list as "output", but it must be text.',
        at: 'project.prs:7',
      },
      {
        message: 'Skill "demo", example "nested" has an object as "output", but it must be text.',
        at: 'project.prs:16',
      },
      {
        message: 'Skill "demo", example "empty" has an empty "output", so it is not printed.',
        at: 'project.prs:18',
      },
      {
        message:
          'Skill "demo", example "plain" is text, but it must be an object with "input" and "output".',
        at: 'project.prs:19',
      },
    ]);
  });

  it('gives the location in an inherited file', async () => {
    const { warnings } = await compile({
      '.promptscript/project.prs': SOURCE.replace(
        '@identity',
        '@inherit ./base\n@identity'
      ).replace(/ {2}bad: \{[\s\S]*?\n {2}\}\n/, ''),
      '.promptscript/base.prs': BASE,
    });

    expect(warnings).toContainEqual({
      message: 'Example "inherited" has an object as "output", but it must be text.',
      at: 'base.prs:5',
    });
    expect(warnings).toContainEqual({
      message: 'Example "incomplete" is missing required "output" field.',
      at: 'base.prs:7',
    });
    expect(warnings).toContainEqual({
      message:
        'Skill "listed" has a list as "examples", but it must be an object with named examples.',
      at: 'base.prs:15',
    });
    expect(warnings).toContainEqual({
      message: 'Skill "nested", example "partial" is missing required "input" field.',
      at: 'base.prs:20',
    });
  });

  it('prints zero and false as text', async () => {
    const { output } = await compile({ '.promptscript/project.prs': SOURCE });

    expect(output).toMatch(
      /### Example: good\n\n\*\*Input:\*\*\n\n```\n0\n```\n\n\*\*Output:\*\*\n\n```\nfalse\n```/
    );
  });

  it('does not print an example with only spaces, as the warning says', async () => {
    const blank = '{ blank: { input: "   " output: "ok" } }';
    const { output, warnings } = await compile({
      '.promptscript/project.prs': `@meta { id: "p" syntax: "1.7.0" }
@identity { """You help.""" }
@examples ${blank}
@skills { s: { description: "d" content: "c" examples: ${blank} } }
`,
    });

    expect(output).not.toContain('Example: blank');
    expect(warnings.map(({ message }) => message)).toEqual([
      'Example "blank" has an empty "input", so it is not printed.',
      'Skill "s", example "blank" has an empty "input", so it is not printed.',
    ]);
  });
});
