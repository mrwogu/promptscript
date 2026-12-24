/** `prs validate` with a real resolver shows what `prs compile` warns about. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { validateCommand } from '../commands/validate.js';

describe('validate with an overlay of a missing target', () => {
  const originalCwd = process.cwd();
  let dir: string;

  beforeEach(async () => {
    process.exitCode = undefined;
    dir = await mkdtemp(join(tmpdir(), 'promptscript-validate-'));
    process.chdir(dir);
    await mkdir('.promptscript');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@identity { """You are a dev.""" }\n' +
        '@extend standards.missing { a: "1" }\n'
    );
    await writeFile('promptscript.yaml', 'id: p\nsyntax: "1.6.0"\ntargets:\n  - claude\n');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(dir, { recursive: true, force: true });
  });

  it('reports it under --strict without failing', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ format: 'json', strict: true });

    const report = JSON.parse(log.mock.calls.flat().join('\n'));
    expect(report.resolverWarnings).toEqual([
      expect.stringContaining('@extend target "standards.missing" not found'),
    ]);
    expect(report.success).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });
});
