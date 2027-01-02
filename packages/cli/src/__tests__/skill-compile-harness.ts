import { afterEach, beforeEach, expect, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';

const directories: string[] = [];
const originalCwd = process.cwd();

/** SKILL.md of the skill alpha with one resource. */
export const skillFile = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - references/r.md\n---\n\n${text}\n`;

export async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

export const read = (path: string): Promise<string> => readFile(path, 'utf-8');

/** The manifest of a CLI that does not record where a skill came from. */
export async function forgetOrigins(): Promise<void> {
  const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
    files: Record<string, { origin?: string }>;
  };
  for (const entry of Object.values(manifest.files)) delete entry.origin;
  await write(GENERATED_MANIFEST_FILE, `${JSON.stringify(manifest, null, 2)}\n`);
}

/** Go to a new empty directory, it is removed after the test. */
export async function enterDirectory(): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-skills-'));
  directories.push(directory);
  process.chdir(directory);
}

/** Compile and return the exit code. */
export async function compile(
  options: Parameters<typeof compileCommand>[0] = {}
): Promise<unknown> {
  process.exitCode = undefined;
  await compileCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

/** Two compiles without --force and a clean --check. */
export async function expectSettled(): Promise<void> {
  expect(await compile()).toBeUndefined();
  expect(await compile()).toBeUndefined();
  expect(await compile({ check: true })).toBeUndefined();
}

/** Compile, with --force when the first compile refuses. Returns how often it was needed. */
export async function compileForcing(): Promise<number> {
  if ((await compile()) === undefined) return 0;
  expect(await compile({ force: true })).toBeUndefined();
  return 1;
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
      // Windows keeps the folder until the worker of the last compile has left it
      await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
}
