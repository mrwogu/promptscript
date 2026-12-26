import { afterEach, beforeEach, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const directories: string[] = [];
const originalCwd = process.cwd();

export async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

export const read = (path: string): Promise<string> => readFile(path, 'utf-8');

/** Go to a new empty directory, it is removed after the test. */
export async function enterDirectory(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-skills-'));
  directories.push(directory);
  process.chdir(directory);
}

/** Silence the console before each test, and clean up after it. */
export function useCompileHooks(): void {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    process.chdir(originalCwd);
    for (const directory of directories.splice(0)) {
      await rm(directory, { recursive: true, force: true });
    }
  });
}
