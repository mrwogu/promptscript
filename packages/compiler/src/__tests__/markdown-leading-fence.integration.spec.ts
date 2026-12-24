import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { compileBlock } from './compile-block.js';
import { removeTempProjects } from './temp-project.js';

afterEach(removeTempProjects);

describe.each([
  ['knowledge', '## A'],
  ['standards', '## A'],
  ['context', '## A'],
  ['context', '## Architecture'],
  ['knowledge', '## Post-Work Verification'],
])('an indented fence below the first heading of @%s (%s)', (block, heading) => {
  const body = `${heading}\n\n    \`\`\`sh\n    ls\n    \`\`\`\n\nEnd.`;

  it.each(Object.keys(BUILTIN_FORMATTERS))('%s closes it', async (name) => {
    for (const output of await compileBlock(block, body, name)) {
      if (!output.includes('```sh')) continue;
      expect(output).toMatch(/^```sh\n *ls\n```$/m);
    }
  });
});
