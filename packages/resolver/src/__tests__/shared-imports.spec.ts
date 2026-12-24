import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';

describe('files which are imported many times', () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'prs-shared-'));
  });
  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
  });

  /** Files `a<level>` and `b<level>`, which each import both files of the next level. */
  async function resolveLadder(depth: number): ReturnType<Resolver['resolve']> {
    for (let level = 0; level < depth; level++) {
      const body =
        level === depth - 1
          ? '@context { end: "1" }'
          : `@use ./a${level + 1}\n@use ./b${level + 1}`;
      for (const side of ['a', 'b']) {
        writeFileSync(join(directory, `${side}${level}.prs`), `${META}\n${body}\n`);
      }
    }
    const entry = join(directory, 'project.prs');
    writeFileSync(entry, `${META}\n@use ./a0\n@use ./b0\n`);
    const resolver = new Resolver({ registryPath: join(directory, 'r'), localPath: directory });
    return resolver.resolve(entry);
  }

  it('should resolve them without work for every import path', async () => {
    const result = await resolveLadder(14);

    expect(result.errors).toEqual([]);
    expect(result.ast).not.toBeNull();
  }, 30000);

  it('should keep one provenance step for each import statement', async () => {
    const result = await resolveLadder(4);

    const entry = result.provenance.entries.find((candidate) => candidate.path === 'context.end');
    const imports = entry!.history
      .filter((step) => step.reference !== undefined)
      .map((step) => `${step.source.file}:${step.source.line} ${step.reference}`);
    expect(imports.length).toBeGreaterThan(0);
    expect(new Set(imports).size).toBe(imports.length);
  });
});
