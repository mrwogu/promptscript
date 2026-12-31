import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Compiler } from '../compiler.js';

/** The whole feature is checked with both compilers in a spec of the CLI. */
describe('onlyFor with a target which the compile leaves out', () => {
  let directory = '';

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it('warns when this target reads the file too', async () => {
    directory = await realpath(await mkdtemp(join(tmpdir(), 'prs-only-for-')));
    await writeFile(
      join(directory, 'project.prs'),
      `@meta { id: "t" syntax: "1.8.0" }
@skills { s: { description: "S" content: "Do." onlyFor: ["codex"] } }`
    );
    const compiler = new Compiler({
      resolver: { registryPath: directory },
      validator: { targets: [{ name: 'codex' }, { name: 'amp' }] },
      formatters: ['codex'],
    });

    const { warnings } = await compiler.compile(join(directory, 'project.prs'));

    expect(warnings.map(({ message }) => message)).toEqual([
      expect.stringContaining("'amp' reads '.agents/skills/s/SKILL.md' too"),
    ]);
  });
});
