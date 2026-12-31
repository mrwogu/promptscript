import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getLatestSyntaxVersion } from '@promptscript/core';
import { upgradeCommand } from '../upgrade.js';

const ps045Lines = (): unknown[] =>
  vi.mocked(console.log).mock.calls.filter(([line]) => String(line).includes('PS045'));

describe('upgradeCommand', () => {
  let tmpDir: string;
  let origCwd: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'prs-upgrade-'));
    origCwd = process.cwd();
    process.chdir(tmpDir);
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    process.chdir(origCwd);
    process.exitCode = undefined;
    rmSync(tmpDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('should upgrade syntax to latest version', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {\n  id: "test"\n  syntax: "1.0.0"\n}\n\n@identity {\n  """\n  test\n  """\n}\n`
    );

    await upgradeCommand({ dryRun: false });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain(`syntax: "${getLatestSyntaxVersion()}"`);
  });

  it('should skip files already at latest', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const latest = getLatestSyntaxVersion();
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {\n  id: "test"\n  syntax: "${latest}"\n}\n`
    );

    await upgradeCommand({ dryRun: false });

    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Skipped'));
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('0 file(s) upgraded'));
  });

  it('should upgrade an old file and leave a known newer one alone', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const newer = `@meta {\n  id: "newer"\n  syntax: "1.6.0"\n}\n`;
    writeFileSync(
      join(tmpDir, '.promptscript', 'a-old.prs'),
      `@meta {\n  id: "old"\n  syntax: "1.4.0"\n}\n`
    );
    writeFileSync(join(tmpDir, '.promptscript', 'b-new.prs'), newer);

    await upgradeCommand({ dryRun: false });

    expect(process.exitCode).toBeUndefined();
    expect(readFileSync(join(tmpDir, '.promptscript', 'a-old.prs'), 'utf-8')).toContain(
      `syntax: "${getLatestSyntaxVersion()}"`
    );
    expect(readFileSync(join(tmpDir, '.promptscript', 'b-new.prs'), 'utf-8')).toBe(newer);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('already at 1.6.0'));
  });

  describe('PS045 note', () => {
    const writePrs = (name: string, version: string): void => {
      mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
      writeFileSync(
        join(tmpDir, '.promptscript', name),
        `@meta {\n  id: "test"\n  syntax: "${version}"\n}\n`
      );
    };

    it('should name PS045 once when files cross 1.6.0', async () => {
      writePrs('a.prs', '1.5.0');
      writePrs('b.prs', '1.0.0');

      await upgradeCommand({ dryRun: false });

      expect(ps045Lines()).toEqual([
        ['From 1.6.0, PS045 warns about {{name}} left in text. Run `prs validate` to see where.'],
      ]);
    });

    it('should name PS045 in dry-run mode', async () => {
      writePrs('a.prs', '1.5.0');

      await upgradeCommand({ dryRun: true });

      expect(ps045Lines()).toHaveLength(1);
    });

    it('should not name PS045 when no file crosses 1.6.0', async () => {
      writePrs('a.prs', getLatestSyntaxVersion());

      await upgradeCommand({ dryRun: false });

      expect(ps045Lines()).toHaveLength(0);
    });
  });

  it('should not write files in dry-run mode', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'project.prs'),
      `@meta {\n  id: "test"\n  syntax: "1.0.0"\n}\n`
    );

    await upgradeCommand({ dryRun: true });

    const content = readFileSync(join(tmpDir, '.promptscript', 'project.prs'), 'utf-8');
    expect(content).toContain('syntax: "1.0.0"');
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('Would upgrade'));
  });

  it('should skip files without @meta', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    writeFileSync(
      join(tmpDir, '.promptscript', 'context.prs'),
      `@context {\n  """\n  just context\n  """\n}\n`
    );

    await upgradeCommand({ dryRun: false });

    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('0 file(s) upgraded'));
  });

  it('should abort all writes when any file is invalid', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const validPath = join(tmpDir, '.promptscript', 'a-valid.prs');
    const invalidPath = join(tmpDir, '.promptscript', 'b-invalid.prs');
    const original = `@meta {\n  id: "test"\n  syntax: "1.0.0"\n}\n`;
    writeFileSync(validPath, original);
    writeFileSync(invalidPath, '@meta {');

    await upgradeCommand({ dryRun: false });

    expect(process.exitCode).toBe(1);
    expect(readFileSync(validPath, 'utf-8')).toBe(original);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('no PromptScript files'));
  });

  it('should reject syntax versions newer than supported', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const filePath = join(tmpDir, '.promptscript', 'project.prs');
    const original = `@meta {\n  id: "test"\n  syntax: "99.0.0"\n}\n`;
    writeFileSync(filePath, original);

    await upgradeCommand({ dryRun: false });

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('supported 1.8.0'));
    expect(readFileSync(filePath, 'utf-8')).toBe(original);
  });

  it('should not follow symbolic links', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const outsidePath = join(tmpDir, 'outside.prs');
    const linkedPath = join(tmpDir, '.promptscript', 'linked.prs');
    const original = `@meta {\n  id: "outside"\n  syntax: "1.0.0"\n}\n`;
    writeFileSync(outsidePath, original);
    symlinkSync(outsidePath, linkedPath);

    await upgradeCommand({ dryRun: false });

    expect(process.exitCode).toBeUndefined();
    expect(readFileSync(outsidePath, 'utf-8')).toBe(original);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('symbolic link'));
  });

  it('should update the parsed meta block and preserve file mode', async () => {
    mkdirSync(join(tmpDir, '.promptscript'), { recursive: true });
    const filePath = join(tmpDir, '.promptscript', 'project.prs');
    writeFileSync(
      filePath,
      `# @meta { syntax: "0.1.0" }\n@meta {\n  id: "test"\n  # } inside a comment\n  syntax: "1.0.0"\n}\n`
    );
    chmodSync(filePath, 0o640);

    await upgradeCommand({ dryRun: false });

    const content = readFileSync(filePath, 'utf-8');
    expect(content).toContain('# @meta { syntax: "0.1.0" }');
    expect(content).toContain(`syntax: "${getLatestSyntaxVersion()}"`);
    expect(statSync(filePath).mode & 0o777).toBe(0o640);
  });

  describe('behind a link', () => {
    const old = '@meta { id: "a" syntax: "1.0.0" }\n';
    let outside: string;

    beforeEach(() => {
      outside = mkdtempSync(join(tmpdir(), 'prs-upgrade-outside-'));
    });
    afterEach(() => {
      rmSync(outside, { recursive: true, force: true });
    });

    it('should leave files alone when the folder leads out of the project', async () => {
      writeFileSync(join(outside, 'a.prs'), old);
      symlinkSync(outside, join(tmpDir, '.promptscript'));

      await upgradeCommand({});

      expect(readFileSync(join(outside, 'a.prs'), 'utf-8')).toBe(old);
      expect(console.log).toHaveBeenCalledWith(
        expect.stringContaining('a.prs: a link leads out of the project')
      );
      expect(process.exitCode).toBeUndefined();
    });

    it('should upgrade files when the folder stays in the project', async () => {
      mkdirSync(join(tmpDir, 'prompts'));
      writeFileSync(join(tmpDir, 'prompts', 'a.prs'), old);
      symlinkSync('prompts', join(tmpDir, '.promptscript'));

      await upgradeCommand({});

      expect(readFileSync(join(tmpDir, 'prompts', 'a.prs'), 'utf-8')).toContain(
        `syntax: "${getLatestSyntaxVersion()}"`
      );
    });
  });

  it('should handle empty .promptscript directory', async () => {
    // No .promptscript dir at all
    await upgradeCommand({ dryRun: false });

    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('0 file(s) upgraded'));
  });

  it('should fail when the project directory cannot be scanned', async () => {
    writeFileSync(join(tmpDir, '.promptscript'), 'not a directory');

    await upgradeCommand({ dryRun: false });

    expect(process.exitCode).toBe(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('Cannot scan'));
  });
});
