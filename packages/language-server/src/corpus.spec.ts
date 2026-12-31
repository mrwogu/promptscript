import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
// Only this spec compares with what the CLI resolves, the server itself does not
// eslint-disable-next-line @nx/enforce-module-boundaries
import { Resolver } from '@promptscript/resolver';
import { Validator } from '@promptscript/validator';
import { DiagnosticSeverity } from 'vscode-languageserver';
import { describe, expect, it } from 'vitest';
import { diagnose } from './diagnostics.js';

const ROOT = resolve(__dirname, '../../..');
const SKIPPED = new Set(['node_modules', 'dist', 'coverage', 'tmp']);

function filesBelow(folder: string, extension: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) {
      // Hidden folders hold worktrees and caches, apart from the one of this project
      const hidden = entry.name.startsWith('.') && entry.name !== '.promptscript';
      return hidden || SKIPPED.has(entry.name) ? [] : filesBelow(path, extension);
    }
    return entry.name.endsWith(extension) ? [path] : [];
  });
}

function errorCodes(text: string, fileName: string): string[] {
  return diagnose(text, fileName)
    .filter(({ severity }) => severity === DiagnosticSeverity.Error)
    .map(({ code }) => String(code));
}

/** The codes of the errors in the editor which `prs validate` does not give for the file. */
async function extraErrors(file: string, codes: readonly string[]): Promise<string[]> {
  const resolver = new Resolver({
    registryPath: join(dirname(file), 'registry'),
    localPath: dirname(file),
    projectRoot: dirname(file),
    cache: false,
  });
  // A file which does not resolve is not valid, the CLI stops there
  const resolved = await resolver.resolve(file).catch(() => undefined);
  const ast = resolved?.errors.length === 0 ? resolved.canonicalAst : undefined;
  if (!ast) return [];
  const known = new Set(new Validator().validate(ast).errors.map(({ ruleId }) => ruleId));
  return codes.filter((code) => !known.has(code));
}

describe('files of this repository', () => {
  it('get no error in the editor which the CLI does not give', { timeout: 60_000 }, async () => {
    const extra: string[] = [];
    for (const file of filesBelow(ROOT, '.prs')) {
      const codes = errorCodes(readFileSync(file, 'utf8'), file);
      if (codes.length === 0) continue;
      for (const code of await extraErrors(file, codes)) extra.push(`${file} ${code}`);
    }

    expect(extra).toEqual([]);
  });

  it('get none for the examples of the documentation either', { timeout: 60_000 }, async () => {
    const folder = await mkdtemp(join(tmpdir(), 'prs-corpus-'));
    const extra: string[] = [];
    try {
      const fence = /^```(?:promptscript|prs)[^\n]*\n([\s\S]*?)^```/gm;
      let count = 0;
      for (const page of filesBelow(join(ROOT, 'docs'), '.md')) {
        for (const [, text] of readFileSync(page, 'utf8').matchAll(fence)) {
          const file = join(folder, `${count++}`, 'project.prs');
          const codes = errorCodes(text!, file);
          if (codes.length === 0) continue;
          await mkdir(dirname(file));
          await writeFile(file, text!);
          for (const code of await extraErrors(file, codes)) extra.push(`${page} ${code}`);
        }
      }
      expect(count).toBeGreaterThan(100);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }

    expect(extra).toEqual([]);
  });
});
