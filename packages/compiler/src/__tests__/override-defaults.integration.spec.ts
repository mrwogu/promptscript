import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Compiler } from '../compiler.js';
import type { CompileResult } from '../types.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

async function compile(source: string): Promise<CompileResult> {
  const root = mkdtempSync(join(tmpdir(), 'promptscript-override-defaults-'));
  directories.push(root);
  writeFileSync(join(root, 'p.prs'), `@meta { id: "p" syntax: "1.6.0" }\n${source}`);
  const compiler = new Compiler({
    resolver: { registryPath: root, projectRoot: root, localPath: root },
    formatters: ['claude'],
  });
  return compiler.compile(join(root, 'p.prs'));
}

const MISMATCH = "Default value for 'count' does not match its type";

describe('typed defaults of an @override', () => {
  it.each([
    ['a value', '{ count?: number = "many" }'],
    ['a block body', 'count?: number = "many"'],
  ])('should check the default when %s replaces a block', async (_name, replacement) => {
    const result = await compile(
      `@params {\n  old: 1\n}\n@override params {\n  ${replacement}\n}\n`
    );

    const found = [...result.errors, ...result.warnings].filter((problem) =>
      problem.message.includes(MISMATCH)
    );
    expect(found).toHaveLength(1);
    expect(found[0]?.location).toMatchObject({ line: 6 });
  });

  it('should accept a default which matches its type', async () => {
    const result = await compile(
      '@params {\n  old: 1\n}\n@override params {\n  { count?: number = 3 }\n}\n'
    );

    expect(result.errors).toEqual([]);
  });
});
