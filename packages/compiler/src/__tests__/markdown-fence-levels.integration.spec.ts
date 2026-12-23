import { afterAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';

const directories: string[] = [];

afterAll(() => {
  for (const directory of directories) rmSync(directory, { recursive: true, force: true });
});

/** Compile one block of text through the parser, for one target. */
async function compile(block: string, body: string, name: string): Promise<string[]> {
  const directory = mkdtempSync(join(tmpdir(), 'fence-levels-'));
  directories.push(directory);
  const indented = body.replace(/^(?=.)/gm, '  ');
  writeFileSync(
    join(directory, 'project.prs'),
    `@meta { id: "p" syntax: "1.6.0" }\n\n@identity {\n  """\n  Dev.\n  """\n}\n\n@${block} {\n  """\n${indented}\n  """\n}\n`
  );
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content);
}

const TARGETS = Object.keys(BUILTIN_FORMATTERS);
const BLOCKS = ['context', 'knowledge', 'standards'];
/** Cursor prints most text as written. */
const CLEANING_TARGETS = TARGETS.filter((name) => name !== 'cursor');

const DEEPER_MARKERS: [string, string][] = [
  ['a marker eight columns deep', '    ```md\n    Type:\n        ```\n    ```'],
  ['a pair eight columns deep', '    ```md\n        ```\n        x\n        ```\n    ```'],
  ['a margin fence with a deeper marker', '```md\nType:\n    ```\n```'],
];

describe.each(DEEPER_MARKERS)('%s', (_name, fence) => {
  const body = `## A\n\n${fence}\n\nEnd.\n\n## Next\n\nZ.`;

  it.each(TARGETS)('%s closes the outer fence', async (name) => {
    for (const block of BLOCKS) {
      for (const output of await compile(block, body, name)) {
        if (!output.includes('End.')) continue;
        // The heading behind the fence is a heading, so it is shifted with the others
        expect(output, block).toMatch(/^ *###? Next$/m);
        expect(output, block).toMatch(/^( *)```\n+End\.$/m);
      }
    }
  });
});

describe('two fences without a closer at different levels', () => {
  const body = 'Type:\n\n    ```\n\nto open, or\n\n        ```\n\nto close.\n\n## Next\n\nZ.';

  it.each(TARGETS)('%s keeps both indented', async (name) => {
    for (const block of BLOCKS) {
      for (const output of await compile(block, body, name)) {
        if (!output.includes('to close.')) continue;
        expect(output.match(/^ {4,}```$/gm), block).toHaveLength(2);
        expect(output, block).toMatch(/^ *###? Next$/m);
      }
    }
  });
});

describe.each([
  ['context', '## A'],
  ['knowledge', '## A'],
  ['standards', '## A'],
])('a fence without a closer below the first heading of @%s', (block, heading) => {
  it.each(TARGETS)('%s keeps it indented', async (name) => {
    for (const output of await compile(block, `${heading}\n\n    \`\`\`\n\nEnd.`, name)) {
      if (output.includes('End.')) expect(output).toMatch(/^ {4,}```$/m);
    }
  });
});

describe.each([
  ['context', '## Architecture'],
  ['knowledge', '## Post-Work Verification'],
  ['knowledge', '## Development Commands'],
])('indented code below the first heading of @%s (%s)', (block, heading) => {
  const body = `${heading}\n\n    pnpm test\n    pnpm lint\n\n\`\`\`sh\nls\n\`\`\``;

  it.each(TARGETS)('%s keeps both lines indented', async (name) => {
    for (const output of await compile(block, body, name)) {
      if (!output.includes('pnpm test')) continue;
      expect(output).toMatch(/^( {4,})pnpm test\n\1pnpm lint$/m);
    }
  });
});

describe.each(['## Development Commands for CI', '## Post-Work Verification of releases'])(
  'the longer title %s',
  (heading) => {
    const body = `## Notes\n\nKeep.\n\n${heading}\n\n\`\`\`sh\nls\n\`\`\``;

    it.each(CLEANING_TARGETS)('%s keeps it whole', async (name) => {
      for (const output of await compile('knowledge', body, name)) {
        if (!output.includes('Keep.')) continue;
        expect(output).toContain(heading.slice(3));
        expect(output).not.toMatch(/^ *(for CI|of releases)$/m);
      }
    });
  }
);
