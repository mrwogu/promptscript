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

const block = (name: string, body: string): string =>
  `@${name} {\n  """\n${body.replace(/^(?=.)/gm, '  ')}\n  """\n}\n`;

/** Compile project files through the parser, for one target. */
async function compile(
  files: Record<string, string>,
  name: string,
  syntax: string
): Promise<string[]> {
  const directory = mkdtempSync(join(tmpdir(), 'joined-fence-'));
  directories.push(directory);
  for (const [file, source] of Object.entries(files)) {
    writeFileSync(join(directory, file), `@meta { id: "p" syntax: "${syntax}" }\n\n${source}`);
  }
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content);
}

/** Whether `End.` is printed inside a fence, or a fence stays open. */
function swallows(output: string): boolean {
  let fence = '';
  for (const line of output.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (!fence) {
      fence = marker?.[1] ?? '';
    } else if (marker?.[1]?.startsWith(fence) && !marker[2]?.trim()) {
      fence = '';
    } else if (line.trim() === 'End.') {
      return true;
    }
  }
  return fence !== '';
}

const TARGETS = Object.keys(BUILTIN_FORMATTERS);
const BLOCKS = ['identity', 'context', 'knowledge', 'standards'];
const identity = block('identity', 'Dev.');

const FENCE = '    ```sh\n    ls\n    ```\n\nEnd.';
const INPUTS: [string, string][] = [
  ['below the first heading', `## A\n\n${FENCE}`],
  ['on the first line', FENCE],
  ['of tildes on the first line', '    ~~~\n    ls\n    ~~~\n\nEnd.'],
  [
    'on the first line with a fence inside',
    '    ```md\n        ```\n        x\n        ```\n    ```\n\nEnd.',
  ],
  ['on the first line before another fence', `${FENCE}\n\n\`\`\`sh\nls\n\`\`\``],
  [
    'of tabs and spaces below the first heading',
    '## A\n\n\t\t```sh\n        ls\n        ```\n\nEnd.',
  ],
];

type Project = (name: string, body: string) => Record<string, string>;

const PROJECTS: [string, Project][] = [
  ['alone', (name, body) => ({ 'project.prs': projectOf(name, body) })],
  [
    'merged by @use',
    (name, body) => ({
      's.prs': block(name, 'Shared.'),
      'project.prs': `@use ./s\n\n${projectOf(name, body)}`,
    }),
  ],
  [
    'merged by @inherit',
    (name, body) => ({
      's.prs': block(name, 'Shared.'),
      'project.prs': `@inherit ./s\n\n${projectOf(name, body)}`,
    }),
  ],
  [
    'added by @extend',
    (name, body) => ({
      'project.prs': `${projectOf(name, 'Shared.')}\n${block(`extend ${name}`, body)}`,
    }),
  ],
];

function projectOf(name: string, body: string): string {
  return name === 'identity' ? block(name, body) : `${identity}\n${block(name, body)}`;
}

// The parser trims a text, so a block which starts with an indented fence has
// its opener at the margin. Only the first line of the whole text can be told
// apart from a fence without a closer, so these inputs are checked alone.
const BELOW_A_HEADING = INPUTS.filter(([, body]) => body.startsWith('## '));

describe.each(PROJECTS)('an indented fence in a block %s', (kind, project) => {
  describe.each(kind === 'alone' ? INPUTS : BELOW_A_HEADING)('%s', (_input, body) => {
    it.each(TARGETS)('%s swallows nothing', async (target) => {
      for (const syntax of ['1.4.0', '1.6.0']) {
        for (const name of BLOCKS) {
          for (const output of await compile(project(name, body), target, syntax)) {
            expect(swallows(output), `@${name} ${syntax}\n${output}`).toBe(false);
          }
        }
      }
    });
  });
});

describe('a fence without a closer at its level, after other text', () => {
  it.each(TARGETS)('%s keeps what follows as CommonMark reads it', async (target) => {
    const body = 'Text.\n\n```sh\nls\n    ```\n\nEnd.';
    for (const output of await compile(
      { 'project.prs': projectOf('knowledge', body) },
      target,
      '1.6.0'
    )) {
      if (output.includes('```sh')) expect(output).toMatch(/^ {4}```$/m);
    }
  });
});

describe('a fence indented by tabs', () => {
  const tabbed = (tabs: string): string => `${tabs}\`\`\`sh\n${tabs}ls\n${tabs}\`\`\`\n\nEnd.`;
  const inputs: [string, string][] = ['\t', '\t\t'].flatMap((tabs) => [
    [`${tabs.length} tabs below the first heading`, `## A\n\n${tabbed(tabs)}`],
    [`${tabs.length} tabs on the first line`, tabbed(tabs)],
  ]);

  describe.each(PROJECTS.slice(0, 2))('in a block %s', (kind, project) => {
    const cases = inputs.filter(([, body]) => kind === 'alone' || body.startsWith('## '));

    it.each(cases)('%s closes and indents the code like the fence', async (_input, body) => {
      for (const target of ['claude', 'cursor', 'antigravity', 'github']) {
        for (const name of ['context', 'knowledge']) {
          for (const output of await compile(project(name, body), target, '1.6.0')) {
            expect(swallows(output), `${target} @${name}\n${output}`).toBe(false);
            if (output.includes('```sh')) {
              // Below other text the indentation can stay, the same on every line.
              const indent = kind === 'alone' ? '()' : '([ \\t]*)';
              const block = new RegExp(`^${indent}\`\`\`sh\n\\1ls\n\\1\`\`\`$`, 'm');
              expect(output, `${target} @${name}`).toMatch(block);
            }
          }
        }
      }
    });
  });
});
