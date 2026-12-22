import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE, hashContent } from '../utils/generated-manifest.js';

const directories: string[] = [];
const originalCwd = process.cwd();

const UNIVERSAL_SKILL = '.agents/skills/promptscript/SKILL.md';
const CLAUDE_SKILL = '.claude/skills/promptscript/SKILL.md';
const OLD_SKILL = '---\nname: promptscript\ndescription: Old bundled skill\n---\n\nOld text.\n';

/** A compiled project without markers, with a target in the universal directory. */
async function createProject(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-bundled-'));
  directories.push(directory);
  await mkdir(join(directory, '.promptscript'), { recursive: true });
  await writeFile(
    join(directory, 'promptscript.yaml'),
    "id: bundled\nsyntax: '1.0.0'\ntargets:\n  - claude\n  - codex\noutput:\n  markers: none\n"
  );
  await writeFile(
    join(directory, '.promptscript/project.prs'),
    '@meta { id: "bundled" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n'
  );
  process.chdir(directory);
  await compileCommand({ cwd: directory });
  return directory;
}

/** Put the files and manifest of an earlier release with another skill text. */
async function installOldSkill(directory: string): Promise<void> {
  const manifestPath = join(directory, GENERATED_MANIFEST_FILE);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf-8')) as {
    files: Record<string, { sha256: string }>;
  };
  for (const path of [UNIVERSAL_SKILL, CLAUDE_SKILL]) {
    await writeFile(join(directory, path), OLD_SKILL);
    manifest.files[path]!.sha256 = hashContent(OLD_SKILL);
  }
  await writeFile(manifestPath, JSON.stringify(manifest));
}

async function exitCodeOf(command: () => Promise<unknown>): Promise<unknown> {
  process.exitCode = undefined;
  await command();
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

const read = (directory: string, path: string): Promise<string> =>
  readFile(join(directory, path), 'utf-8');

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

describe('bundled skill without markers', () => {
  it('is upgraded and not read back as a skill of the user', async () => {
    const directory = await createProject();
    const current = await read(directory, UNIVERSAL_SKILL);
    await installOldSkill(directory);

    const compiled = await exitCodeOf(() => compileCommand({ check: true }));
    const diffed = await exitCodeOf(() => diffCommand({ check: true, pager: false }));
    await compileCommand({});

    expect([compiled, diffed]).toEqual([1, 1]);
    expect(await read(directory, UNIVERSAL_SKILL)).toBe(current);
    expect(await read(directory, CLAUDE_SKILL)).toBe(current);
    expect(await exitCodeOf(() => compileCommand({ check: true }))).toBeUndefined();
  });

  it('keeps an own skill of the user with the same name', async () => {
    const directory = await createProject();
    const own = '---\nname: promptscript\ndescription: My skill\n---\n\nMy own text.\n';
    await mkdir(dirname(join(directory, UNIVERSAL_SKILL)), { recursive: true });
    await writeFile(join(directory, UNIVERSAL_SKILL), own);

    await compileCommand({ force: true });
    await compileCommand({ force: true });

    expect(await read(directory, UNIVERSAL_SKILL)).toContain('My own text.');
    expect(await read(directory, CLAUDE_SKILL)).toContain('My own text.');
  });
});
