import { afterEach, describe, expect, it } from 'vitest';
import type { CompilerOptions } from '../types.js';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

type FormatterEntry = NonNullable<CompilerOptions['formatters']>[number];

const TEXT = 'Call `first\n  __init__ src/*` now.\n\n  Not `closed\n\n  __main__ ` here.';
const SOURCE = `@meta { id: "code-span" syntax: "1.4.0" }
@identity {
  """
  ${TEXT}
  """
}
@context {
  """
  ${TEXT}
  """
}
@standards {
  code: ["""
  ${TEXT}
  """]
}
`;

const CASES: Array<[string, FormatterEntry]> = [
  ...['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'].map(
    (name): [string, FormatterEntry] => [name, { name }]
  ),
  ['factory split', { name: 'factory', config: { version: 'multifile', rulesMode: 'split' } }],
];

afterEach(removeTempProjects);

describe('a code span over two lines', () => {
  it.each(CASES)('%s keeps it as written', async (_label, formatter) => {
    const root = createTempProject({ '.promptscript/project.prs': SOURCE });
    const result = await createProjectCompiler(root, [formatter]).compile(
      `${root}/.promptscript/project.prs`
    );
    const output = [...result.outputs.values()].map((file) => file.content).join('\n');

    expect(result.errors).toEqual([]);
    expect(output).toMatch(/`first\n *__init__ src\/\*` now\./);
    expect(output).not.toMatch(/\\_\\_init/);
    expect(output).toContain(String.raw`\_\_main\_\_`);
  });
});
