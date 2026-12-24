import { afterAll, describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { BUILTIN_FORMATTERS } from '@promptscript/formatters';
import { Compiler } from '../compiler.js';
import { createTempProject, removeTempProjects } from './temp-project.js';

afterAll(removeTempProjects);

/** Compile one project through the parser, for one target. The files of each version. */
async function compile(body: string, target: string): Promise<string[][]> {
  const source = `@meta { id: "p" syntax: "1.6.0" }\n@identity { """Dev.""" }\n${body}\n`;
  const directory = createTempProject({ 'project.prs': source });
  const versions: string[][] = [];
  for (const version of ['simple', 'multifile', 'full']) {
    const compiler = new Compiler({
      resolver: { registryPath: directory, projectRoot: directory, cache: false },
      formatters: [{ name: target, config: { version } }],
    });
    const result = await compiler.compile(join(directory, 'project.prs'));
    expect(result.errors).toEqual([]);
    versions.push([...result.outputs.values()].map((output) => output.content));
  }
  return versions;
}

/** A marker is on a line of its own, and every fence is closed before `End.`. */
function broken(output: string): boolean {
  let open = false;
  for (const line of output.split('\n')) {
    if (line.includes('```')) {
      if (!/^\s*(?:- )?```(?:sh)?$/.test(line)) return true;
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

/** Every version prints the fence and the next field, and no file has it broken. */
async function checkFences(block: string, value: string, target: string): Promise<void> {
  const prompts = `@prompts {\n  reply: { description: "R" compose: [${block}] user: "Hi" }\n}`;
  const source = `@${block} {\n  a: ${value}\n  b: "End."\n}\n${target === 'prompt-text' ? prompts : ''}`;
  for (const files of await compile(source, target)) {
    const all = files.join('\n');
    expect(all, `@${block}`).toMatch(/```sh\n\s*ls\n\s*```/);
    expect(all, `@${block}`).toContain('End.');
    for (const file of files) expect(broken(file), `@${block}\n${file}`).toBe(false);
  }
}

// `bundle` has the composed text of `prompt-text` as a JSON string, without lines
const TARGETS = Object.keys(BUILTIN_FORMATTERS).filter((name) => name !== 'bundle');

describe.each(TARGETS)('%s', (target) => {
  it.each(VALUES)('closes the fence of %s', async (_name, value) => {
    for (const block of BLOCKS) await checkFences(block, value, target);
  });
});
