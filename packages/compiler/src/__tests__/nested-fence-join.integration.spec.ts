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

/** Compile one project through the parser, for one target and all its versions. */
async function compile(body: string, target: string): Promise<string[]> {
  const directory = mkdtempSync(join(tmpdir(), 'fence-join-'));
  directories.push(directory);
  const source = `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${body}\n`;
  writeFileSync(join(directory, 'project.prs'), source);
  const outputs: string[] = [];
  for (const version of ['simple', 'multifile', 'full']) {
    const compiler = new Compiler({
      resolver: { registryPath: directory, projectRoot: directory, cache: false },
      formatters: [{ name: target, config: { version } }],
    });
    const result = await compiler.compile(join(directory, 'project.prs'));
    expect(result.errors).toEqual([]);
    outputs.push(...[...result.outputs.values()].map((output) => output.content));
  }
  return outputs;
}

/** A marker is on a line of its own, and every fence is closed before `End.`. */
function broken(output: string): boolean {
  let open = false;
  for (const line of output.split('\n')) {
    if (line.includes('```')) {
      if (!/^\s*```(?:sh)?$/.test(line)) return true;
      open = !open;
    } else if (open && line.includes('End.')) {
      return true;
    }
  }
  return open;
}

const text = (body: string): string => `"""\n${body}\n"""`;
const ENDS = text('Text.\n\n```sh\nls\n```');
const ALONE = text('```sh\nls\n```');

const VALUES: [string, string][] = [
  ['a text which ends in a fence before a field', `{ y: { t: ${ENDS} z: "2" } }`],
  ['a text which is a fence before a field', `{ y: { t: ${ALONE} z: "2" } }`],
  ['a fence as the last field', `{ y: { z: "2" t: ${ALONE} } }`],
  ['a list of a text which ends in a fence', `{ y: [${ENDS}, "2"] }`],
  ['a list of fences', `{ y: ["2", ${ALONE}, ${ALONE}] }`],
];

const BLOCKS = ['standards', 'context', 'knowledge', 'restrictions'];

describe.each(Object.keys(BUILTIN_FORMATTERS))('%s', (target) => {
  it.each(VALUES)('closes the fence of %s', async (_name, value) => {
    for (const block of BLOCKS) {
      for (const output of await compile(`@${block} {\n  a: ${value}\n  b: "End."\n}`, target)) {
        expect(broken(output), `@${block}\n${output}`).toBe(false);
      }
    }
  });
});
