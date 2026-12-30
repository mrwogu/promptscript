import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Compiler } from '../compiler.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const GUARDS = `${META}\n@guards {\n  security: { content: "Check the input." }\n}\n`;

describe('required guards from another file', () => {
  let directory = '';

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function errorsOf(entry: string): Promise<string[]> {
    // The temp folder of macOS is a symbolic link
    directory = await realpath(await mkdtemp(join(tmpdir(), 'prs-guards-')));
    await writeFile(join(directory, 'guards.prs'), GUARDS);
    await writeFile(join(directory, 'project.prs'), `${META}\n${entry}\n`);
    const compiler = new Compiler({
      resolver: { registryPath: directory },
      validator: { requiredGuards: ['security'] },
      formatters: [],
    });
    const result = await compiler.compile(join(directory, 'project.prs'));
    return result.errors.map((error) => error.message);
  }

  it.each(['@use ./guards', '@inherit ./guards'])('should count the guard of %s', async (entry) => {
    expect(await errorsOf(entry)).toEqual([]);
  });

  it('should not count an import which is a comment', async () => {
    expect(await errorsOf('# @use ./guards')).toEqual([
      'Missing @guards block. Required guards: security',
    ]);
  });
});
