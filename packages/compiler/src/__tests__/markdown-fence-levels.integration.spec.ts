import { afterEach, describe, expect, it } from 'vitest';
import { isPromptTarget } from '@promptscript/core';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { compileBlock, printing, removeTempProjects } from './temp-project.js';

afterEach(removeTempProjects);

/** Prompt targets write no instruction file. */
const TARGETS = Object.keys(BUILTIN_FORMATTERS).filter((name) => !isPromptTarget(name));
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
      for (const output of printing(await compileBlock(block, body, name), 'End.')) {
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
      for (const output of printing(await compileBlock(block, body, name), 'to close.')) {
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
    const body = `${heading}\n\n    \`\`\`\n\nEnd.`;

    for (const output of printing(await compileBlock(block, body, name), 'End.')) {
      expect(output).toMatch(/^ {4,}```$/m);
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
    for (const output of printing(await compileBlock(block, body, name), 'pnpm test')) {
      expect(output).toMatch(/^( {4,})pnpm test\n\1pnpm lint$/m);
    }
  });
});

describe.each(['## Development Commands for CI', '## Post-Work Verification of releases'])(
  'the longer title %s',
  (heading) => {
    const body = `## Notes\n\nKeep.\n\n${heading}\n\n\`\`\`sh\nls\n\`\`\``;

    it.each(CLEANING_TARGETS)('%s keeps it whole', async (name) => {
      for (const output of printing(await compileBlock('knowledge', body, name), 'Keep.')) {
        expect(output).toContain(heading.slice(3));
        expect(output).not.toMatch(/^ *(for CI|of releases)$/m);
      }
    });
  }
);
