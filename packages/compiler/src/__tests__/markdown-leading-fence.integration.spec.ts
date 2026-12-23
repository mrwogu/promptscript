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
  const directory = mkdtempSync(join(tmpdir(), 'leading-fence-'));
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

describe.each([
  ['knowledge', '## A'],
  ['standards', '## A'],
  ['context', '## A'],
  ['context', '## Architecture'],
  ['knowledge', '## Post-Work Verification'],
])('an indented fence below the first heading of @%s (%s)', (block, heading) => {
  const body = `${heading}\n\n    \`\`\`sh\n    ls\n    \`\`\`\n\nEnd.`;

  it.each(Object.keys(BUILTIN_FORMATTERS))('%s closes it', async (name) => {
    for (const output of await compile(block, body, name)) {
      if (!output.includes('```sh')) continue;
      expect(output).toMatch(/^```sh\n *ls\n```$/m);
    }
  });
});
