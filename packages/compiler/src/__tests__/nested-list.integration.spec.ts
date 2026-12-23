import { afterEach, describe, expect, it } from 'vitest';
import type { CompilerOptions } from '../types.js';
import { createProjectCompiler, createTempProject, removeTempProjects } from './temp-project.js';

type FormatterEntry = NonNullable<CompilerOptions['formatters']>[number];

const list = (name: string): string => `"""
  Text of ${name}.

  - ${name} item
    - ${name} nested
      more text

      \`\`\`sh
      ${name} code
        deeper
      \`\`\`
  - ${name} last
  """`;

const PROJECT = `@meta { id: "nested-list" syntax: "1.4.0" }
@inherit ./base
@identity {
  ${list('identity')}
}
@context {
  ${list('context')}
}
@knowledge {
  ${list('knowledge')}
}
@guards { api: { applyTo: ["src/**/*.ts"], description: "Rules", content: ${list('guard')} } }
@shortcuts { "/deploy": { description: "Deploy", steps: ["one"], content: ${list('command')} } }
`;
const BASE = `@meta { id: "base" syntax: "1.4.0" }
@identity {
    """
        Base text.

        - base item
          - base nested
    """
}
`;

const CASES: Array<[string, FormatterEntry]> = [
  ...['claude', 'cursor', 'github', 'factory', 'codex', 'gemini', 'antigravity'].flatMap((name) =>
    [undefined, 'full'].map((version): [string, FormatterEntry] => [
      `${name} ${version ?? 'default'}`,
      { name, config: { version } } as FormatterEntry,
    ])
  ),
  ['factory split', { name: 'factory', config: { version: 'multifile', rulesMode: 'split' } }],
];

const compile = async (formatter: FormatterEntry, verbatimMarkdown: boolean): Promise<string> => {
  const root = createTempProject({
    '.promptscript/project.prs': PROJECT,
    '.promptscript/base.prs': BASE,
  });
  const compiler = createProjectCompiler(root, [formatter], { verbatimMarkdown });
  const result = await compiler.compile(`${root}/.promptscript/project.prs`);

  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((file) => file.content).join('\n');
};

afterEach(removeTempProjects);

describe.each([false, true])('a nested list (verbatim: %s)', (verbatimMarkdown) => {
  it.each(CASES)('%s keeps it nested in every block', async (_label, formatter) => {
    const output = await compile(formatter, verbatimMarkdown);

    expect(output).toContain('- base item\n  - base nested');
    const names = ['identity', 'context', 'knowledge', 'guard', 'command'];
    const printed = names.filter((name) => output.includes(`- ${name} item`));
    expect(printed).toEqual(expect.arrayContaining(['identity', 'context', 'knowledge']));
    for (const name of printed) {
      expect(output).toContain(
        [
          `- ${name} item`,
          `  - ${name} nested`,
          '    more text',
          '',
          '    ```sh',
          `    ${name} code`,
          '      deeper',
          '    ```',
          `- ${name} last`,
        ].join('\n')
      );
    }
  });
});
