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
async function createProject(listed: boolean | 'references' = true): Promise<string> {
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
      (listed === 'references'
        ? 'references:\n  - scripts/run.sh\n'
        : listed
          ? 'scripts:\n  - scripts/run.sh\n'
          : '') +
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

  it.each([false, 'references'] as const)('handles advisory skill mode (%s)', async (listed) => {
    const script = await createProject(listed);
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();

    await chmod(script, 0o644);
    expect((await compileCheck()).text).toContain('Executable bit differs (advisory)');
    expect((await diffCheck()).text).toContain('executable bit differs');
    const jsonDiff = await run(() => diffCommand({ check: true, format: 'json' }));
    expect(jsonDiff.code).toBeUndefined();
    expect(jsonDiff.text).toContain('Executable bit differs (advisory)');
    expect(JSON.parse(jsonDiff.text).warnings).toContainEqual(
      expect.objectContaining({
        code: 'DIFF0005',
        message: expect.stringContaining('Executable bit differs (advisory)'),
      })
    );
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).not.toBe(0);

    await chmod(join(process.cwd(), '.promptscript/skills/alpha/scripts/run.sh'), 0o644);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
  });

  it.each([
    { listed: true, checkCode: 1 },
    { listed: false, checkCode: undefined },
  ])('does not call files up to date when it names a mode ($listed)', async (example) => {
    const script = await createProject(example.listed);
    expect((await diffCheck()).text).toContain('All files are up to date');
    await chmod(script, 0o644);

    const diffed = await run(() => diffCommand({ pager: false }));
    const checked = await diffCheck();

    for (const { text } of [diffed, checked]) {
      expect(text).toContain('executable bit differs');
      expect(text).not.toContain('up to date');
    }
    expect(diffed.code).toBeUndefined();
    expect(checked.code).toBe(example.checkCode);
  });

  it.each([false, true])('reports mode drift alongside content changes (%s)', async (listed) => {
    const script = await createProject(listed);
    await chmod(script, 0o644);
    await writeFile(
      join(process.cwd(), '.promptscript/skills/alpha/scripts/run.sh'),
      '#!/bin/sh\necho changed\n'
    );

    const diff = await run(() => diffCommand({ pager: false }));
    expect(diff.text).toContain('(modified)');
    expect(diff.text).toContain('executable bit differs');
    expect(diff.code).toBeUndefined();
    expect((await diffCheck()).code).toBe(1);
  });

  it('preserves shared resource mode and keeps mode differences advisory', async () => {
    await createProject();
    const shared = join(process.cwd(), '.promptscript/shared');
    await mkdir(shared);
    const source = join(shared, 'run.sh');
    await writeFile(source, '#!/bin/sh\necho shared\n');
    await chmod(source, 0o755);
    await run(() => compileCommand({}));
    const script = join(process.cwd(), '.claude/skills/alpha/@shared/run.sh');
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    await chmod(script, 0o644);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    await chmod(source, 0o644);
    await writeFile(source, '#!/bin/sh\necho changed\n');
    await run(() => compileCommand({}));
    expect((await stat(script)).mode & 0o111).not.toBe(0);
    expect((await compileCheck()).code).toBeUndefined();
  });

  it('preserves advisory executable bits on a content rewrite under a restrictive umask', async () => {
    const script = await createProject(false);
    const source = join(process.cwd(), '.promptscript/skills/alpha/scripts/run.sh');
    await chmod(source, 0o644);
    await chmod(script, 0o641);
    await writeFile(source, '#!/bin/sh\necho rewritten\n');
    const originalMask = process.umask(0o077);
    try {
      await run(() => compileCommand({}));
    } finally {
      process.umask(originalMask);
    }
    expect((await stat(script)).mode & 0o777).toBe(0o601);
    expect((await compileCheck()).code).toBeUndefined();
    expect((await diffCheck()).code).toBeUndefined();
  });

  it('restores requested executable bits on rewrite under a restrictive umask', async () => {
    const script = await createProject();
    await chmod(script, 0o644);
    const originalMask = process.umask(0o177);
    try {
      await run(() => compileCommand({}));
    } finally {
      process.umask(originalMask);
    }
    expect((await stat(script)).mode & 0o777).toBe(0o711);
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
