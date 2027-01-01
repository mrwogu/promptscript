import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { expect, type TestContext } from 'vitest';

/**
 * Skip a spec which has to notice a start of Git. Windows starts only an `.exe` or a `.com`, so
 * the script of `expectNoGit` is not found there and the spec could not fail.
 */
export function skipWhereGitIsNotNoticed({ skip }: TestContext): void {
  skip(process.platform === 'win32', 'A script can not stand in for Git on Windows');
}

/** Run a function and expect that it starts no Git. A script in PATH writes down each call. */
export async function expectNoGit<T>(folder: string, run: () => Promise<T>): Promise<T> {
  const programs = join(folder, 'no-git-bin');
  const log = join(programs, 'calls.log');
  mkdirSync(programs, { recursive: true });
  writeFileSync(join(programs, 'git'), `#!/bin/sh\necho "$@" >> '${log}'\nexit 1\n`);
  chmodSync(join(programs, 'git'), 0o755);
  const path = process.env['PATH'];
  process.env['PATH'] = `${programs}${delimiter}${path ?? ''}`;
  try {
    return await run();
  } finally {
    process.env['PATH'] = path;
    expect(existsSync(log) ? readFileSync(log, 'utf-8') : '').toBe('');
  }
}
