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

/** Compile one project through the parser, for one target. */
async function compile(body: string, target: string): Promise<string[]> {
  const directory = mkdtempSync(join(tmpdir(), 'dash-items-'));
  directories.push(directory);
  const source = `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${body}\n`;
  writeFileSync(join(directory, 'project.prs'), source);
  const compiler = new Compiler({
    resolver: { registryPath: directory, projectRoot: directory, cache: false },
    formatters: [{ name: target, config: { version: 'full' } }],
  });
  const result = await compiler.compile(join(directory, 'project.prs'));
  expect(result.errors).toEqual([]);
  return [...result.outputs.values()].map((output) => output.content);
}

const block = (name: string, lines: string): string => `@${name} {\n${lines}\n}`;
const ENTRY = '  - "ITEM"';
const PROMPT = (name: string): string =>
  `\n@prompts {\n  reply: { description: "R" compose: [${name}] user: "Hi" }\n}`;

const CASES: [string, (name: string) => string][] = [
  ['a list', (name) => block(name, `${ENTRY}\n  items: ["OWNI"]`)],
  ['a list above the entry', (name) => block(name, `  items: ["OWNI"]\n${ENTRY}`)],
  ['a string', (name) => block(name, `${ENTRY}\n  items: "OWNI"`)],
  [
    'added by @extend',
    (name) =>
      `${block(name, `${ENTRY}\n  b: "1"`)}\n${block(`extend ${name}`, '  items: ["OWNI"]')}`,
  ],
  [
    'added by a second @extend of a nested value',
    (name) =>
      `${block(name, '  a: { b: "1" }')}\n@extend ${name}.a {\n${ENTRY}\n}\n@extend ${name}.a {\n  items: ["OWNI"]\n}`,
  ],
  [
    'in a nested value',
    (name) =>
      `${block(name, '  a: { b: "1" }')}\n@extend ${name}.a {\n${ENTRY}\n  items: ["OWNI"]\n}`,
  ],
];

const count = (text: string, word: string): number => text.split(word).length - 1;

describe.each(Object.keys(BUILTIN_FORMATTERS))('%s', (target) => {
  it.each(CASES)('keeps the dash entries next to `items`: %s', async (_name, source) => {
    for (const name of ['standards', 'context', 'knowledge', 'restrictions']) {
      const prompts = target === 'bundle' || target === 'prompt-text' ? PROMPT(name) : '';
      for (const output of await compile(`${source(name)}${prompts}`, target)) {
        if (!output.includes('OWNI')) continue;
        expect(count(output, 'ITEM'), `@${name}\n${output}`).toBe(count(output, 'OWNI'));
        // @restrictions lists its entries and `items` in the order of the source
        if (name === 'restrictions') continue;
        expect(output.indexOf('ITEM'), `@${name}\n${output}`).toBeLessThan(output.indexOf('OWNI'));
      }
    }
  });
});
