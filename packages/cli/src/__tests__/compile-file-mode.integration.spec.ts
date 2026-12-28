import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chmod, mkdtemp, mkdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

const directories: string[] = [];
const originalCwd = process.cwd();
let output: string[] = [];

/** A compiled project with one executable skill script. */
async function createProject(listed = true): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-file-mode-'));
  directories.push(directory);
  const skill = join(directory, '.promptscript/skills/alpha');
  await mkdir(join(skill, 'scripts'), { recursive: true });
  await writeFile(
    join(directory, 'promptscript.yaml'),
    "id: mode\nsyntax: '1.0.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n"
  );
  await writeFile(
    join(directory, '.promptscript/project.prs'),
    '@meta { id: "mode" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n'
  );
  await writeFile(
    join(skill, 'SKILL.md'),
    '---\nname: alpha\ndescription: Alpha\n' +
      (listed ? 'scripts:\n  - scripts/run.sh\n' : '') +
      '---\n\nDo alpha.\n'
  );
  await writeFile(join(skill, 'scripts/run.sh'), '#!/bin/sh\necho hi\n');
  await chmod(join(skill, 'scripts/run.sh'), 0o755);
  process.chdir(directory);
  await compileCommand({ cwd: directory });
  return join(directory, '.claude/skills/alpha/scripts/run.sh');
}

/** Exit code and console text of one command. */
async function run(command: () => Promise<unknown>): Promise<{ code: unknown; text: string }> {
  process.exitCode = undefined;
  output = [];
  await command();
  const code = process.exitCode;
  process.exitCode = undefined;
  return { code, text: output.join('\n') };
}

const compileCheck = () => run(() => compileCommand({ check: true }));
const diffCheck = () => run(() => diffCommand({ check: true, pager: false }));

beforeEach(() => {
  const record = (...values: unknown[]): void => {
    output.push(values.join(' '));
  };
  vi.spyOn(console, 'log').mockImplementation(record);
  vi.spyOn(console, 'error').mockImplementation(record);
  vi.spyOn(console, 'warn').mockImplementation(record);
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  process.chdir(originalCwd);
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe.skipIf(process.platform === 'win32')('executable bit of generated files', () => {
  it('reports a lost executable bit in both checks and restores it', async () => {
    const script = await createProject();
    await chmod(script, 0o644);

    const compiled = await compileCheck();
    const diffed = await diffCheck();
    const text = await run(() => diffCommand({ pager: false }));

    expect(compiled.code).toBe(1);
    expect(compiled.text).toContain('Would update mode');
    expect(diffed.code).toBe(1);
    expect(text.text).toContain('executable bit differs');
    expect((await stat(script)).mode & 0o111).toBe(0);

    const written = await run(() => compileCommand({}));

    expect(written.text).not.toContain(`Unchanged ${script}`);
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
  });

  it('preserves and checks the executable bit of an unlisted skill script', async () => {
    const script = await createProject(false);
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();

    await chmod(script, 0o644);
    expect((await compileCheck()).code).toBe(1);
    expect((await diffCheck()).code).toBe(1);
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).not.toBe(0);

    await chmod(join(process.cwd(), '.promptscript/skills/alpha/scripts/run.sh'), 0o644);
    expect((await compileCheck()).code).toBe(1);
    expect((await diffCheck()).code).toBe(1);
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
  });

  it('accepts other permission bits and leaves the file alone', async () => {
    const script = await createProject();
    await chmod(script, 0o775);
    const before = await stat(script);

    const compiled = await compileCheck();
    const diffed = await diffCheck();
    await run(() => compileCommand({}));
    const after = await stat(script);

    expect(compiled.code).toBeUndefined();
    expect(diffed.code).toBeUndefined();
    expect(after.ino).toBe(before.ino);
    expect(after.mode & 0o777).toBe(0o775);
  });
});
