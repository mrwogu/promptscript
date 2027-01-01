import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getSkillWrites } from '../../commands/init.js';
import { createDefaultServices, type CliServices } from '../../services.js';
import { executeWritePlan } from '../write-plan.js';

function createServices(files: Record<string, string>): {
  services: CliServices;
  writeFile: ReturnType<typeof vi.fn>;
  rm: ReturnType<typeof vi.fn>;
} {
  const writeFile = vi.fn(async (path: string, content: string) => {
    files[path] = content;
  });
  const rm = vi.fn(async (path: string) => {
    delete files[path];
  });
  const services = {
    fs: {
      existsSync: vi.fn((path: string) => files[path] !== undefined),
      readFile: vi.fn(async (path: string) => files[path] ?? ''),
      readFileSync: vi.fn((path: string) => files[path] ?? ''),
      writeFile,
      mkdir: vi.fn().mockResolvedValue(undefined),
      readdir: vi.fn().mockResolvedValue([]),
      rm,
    },
    prompts: {},
    cwd: '/project',
  } as unknown as CliServices;

  return { services, writeFile, rm };
}

describe('executeWritePlan', () => {
  it('rejects user-owned conflicts before writing any file', async () => {
    const files = { 'existing.md': 'user content' };
    const { services, writeFile } = createServices(files);

    await expect(
      executeWritePlan(
        [
          { path: 'new.md', content: 'new' },
          { path: 'existing.md', content: 'replacement' },
        ],
        services
      )
    ).rejects.toThrow('Refusing to overwrite');

    expect(writeFile).not.toHaveBeenCalled();
    expect(files).toEqual({ 'existing.md': 'user content' });
  });

  it.each(['../outside.md', 'C:outside.md'])(
    'rejects unsafe path %s before writing',
    async (path) => {
      const files: Record<string, string> = {};
      const { services, writeFile } = createServices(files);

      await expect(executeWritePlan([{ path, content: 'new' }], services)).rejects.toThrow(
        'must stay inside the project'
      );

      expect(writeFile).not.toHaveBeenCalled();
    }
  );

  it('rejects duplicate normalized paths', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);

    await expect(
      executeWritePlan(
        [
          { path: 'same.md', content: 'first' },
          { path: 'same.md', content: 'second' },
        ],
        services
      )
    ).rejects.toThrow('duplicate path');

    expect(writeFile).not.toHaveBeenCalled();
  });

  it('rejects a link without its target, also with force', async () => {
    const { services, writeFile } = createServices({});
    services.fs.realpath = vi.fn(async (path) => String(path));
    services.fs.lstat = vi.fn().mockResolvedValue({ isSymbolicLink: () => true });

    await expect(
      executeWritePlan([{ path: 'a.md', content: 'new' }], services, { force: true })
    ).rejects.toThrow('Refusing to replace symbolic link: a.md');
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('names an error when a path cannot be looked at', async () => {
    const { services } = createServices({});
    services.fs.realpath = vi.fn(async (path) => String(path));
    services.fs.lstat = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('no'), { code: 'EACCES' }));

    await expect(executeWritePlan([{ path: 'a.md', content: 'new' }], services)).rejects.toThrow(
      'no'
    );
  });

  it('rejects an existing symbolic-link destination', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);
    services.fs.existsSync = vi.fn((path: unknown) =>
      ['/project', '/project/link.md'].includes(String(path))
    ) as unknown as CliServices['fs']['existsSync'];
    services.fs.realpath = vi.fn(async (path: unknown) => String(path)) as NonNullable<
      CliServices['fs']['realpath']
    >;
    services.fs.lstat = vi.fn().mockResolvedValue({
      isSymbolicLink: () => true,
    }) as unknown as NonNullable<CliServices['fs']['lstat']>;

    await expect(executeWritePlan([{ path: 'link.md', content: 'new' }], services)).rejects.toThrow(
      'Refusing to replace symbolic link'
    );

    expect(writeFile).not.toHaveBeenCalled();
  });

  it('rejects writes through a symlinked parent outside the project', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);
    services.fs.existsSync = vi.fn(
      (path: unknown) => String(path) === '/project' || String(path) === '/project/link'
    ) as unknown as CliServices['fs']['existsSync'];
    services.fs.realpath = vi.fn(async (path: string) =>
      path === '/project/link' ? '/outside' : path
    ) as NonNullable<CliServices['fs']['realpath']>;

    await expect(
      executeWritePlan([{ path: 'link/output.md', content: 'new' }], services)
    ).rejects.toThrow('escapes the project');

    expect(writeFile).not.toHaveBeenCalled();
  });

  it('allows managed PromptScript files to be updated', async () => {
    const marker = '<!-- PromptScript 2026-01-01T00:00:00.000Z - do not edit -->';
    const files = { 'managed.md': `${marker}\nold` };
    const { services } = createServices(files);

    const result = await executeWritePlan(
      [{ path: 'managed.md', content: `${marker}\nnew` }],
      services
    );

    expect(result.updated).toEqual(['managed.md']);
    expect(files['managed.md']).toContain('new');
  });

  it('keeps a SKILL.md of the user which mentions the marker of init', async () => {
    const path = '.promptscript/skills/promptscript/SKILL.md';
    const own = '---\nname: promptscript\n---\n\n```yaml\n# promptscript-generated: true\n```\n';
    const files = { [path]: own };
    const { services, writeFile } = createServices(files);

    await expect(executeWritePlan(getSkillWrites([]), services)).rejects.toThrow(
      'Refusing to overwrite'
    );

    expect(writeFile).not.toHaveBeenCalled();
    expect(files[path]).toBe(own);
  });

  it('does not treat prose that mentions a marker as managed content', async () => {
    const files = {
      'guide.md': 'Use `<!-- PromptScript generated -->` to identify generated output.',
    };
    const { services, writeFile } = createServices(files);

    await expect(
      executeWritePlan([{ path: 'guide.md', content: 'replacement' }], services)
    ).rejects.toThrow('Refusing to overwrite');

    expect(writeFile).not.toHaveBeenCalled();
  });

  it('reports dry-run changes without writing', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);

    const result = await executeWritePlan([{ path: 'new.md', content: 'new' }], services, {
      dryRun: true,
    });

    expect(result.created).toEqual(['new.md']);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('stops when a file is not the one of the plan any more', async () => {
    const files: Record<string, string> = { 'a.md': 'new text' };
    const { services, writeFile } = createServices(files);

    await expect(
      executeWritePlan([{ path: 'a.md', content: 'x', before: 'old text' }], services, {
        force: true,
      })
    ).rejects.toThrow('a.md was changed while the command was running');
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('keeps what somebody else writes between the renames', async () => {
    const files: Record<string, string> = { 'a.md': 'a', 'b.md': 'b', 'c.md': 'c' };
    const { services } = createServices(files);
    services.fs.rename = vi.fn(async (from, to) => {
      files[String(to)] = files[String(from)]!;
      delete files[String(from)];
      if (to === 'b.md') Object.assign(files, { 'b.md': 'other b', 'c.md': 'other c' });
    });
    const writes = ['a.md', 'b.md', 'c.md'].map((path) => ({ path, content: 'new' }));

    await expect(executeWritePlan(writes, services, { force: true })).rejects.toThrow(
      /^c\.md was changed.*Rollback failed for 1 operation/
    );

    expect(files).toEqual({ 'a.md': 'a', 'b.md': 'other b', 'c.md': 'other c' });
  });

  it('skips byte-identical files', async () => {
    const files = { 'same.md': 'same' };
    const { services, writeFile } = createServices(files);

    const result = await executeWritePlan([{ path: 'same.md', content: 'same' }], services);

    expect(result.unchanged).toEqual(['same.md']);
    expect(writeFile).not.toHaveBeenCalled();
  });

  it('leaves a file which differs only in its line ends', async () => {
    const files = { 'crlf.md': 'a\r\nb\r\n', 'lf.md': 'a\nb\n' };
    const { services, writeFile } = createServices(files);

    const result = await executeWritePlan(
      [
        { path: 'crlf.md', content: 'a\nb\n' },
        { path: 'lf.md', content: 'a\r\nb\r\n' },
      ],
      services
    );

    expect(result.unchanged).toEqual(['crlf.md', 'lf.md']);
    expect(writeFile).not.toHaveBeenCalled();
  });

  async function copyOver(current: Buffer, next: Buffer): Promise<string[]> {
    const { services } = createServices({});
    services.fs.existsSync = vi.fn().mockReturnValue(true);
    services.fs.readFile = vi.fn().mockResolvedValue(current);
    const result = await executeWritePlan([{ path: 'copy.sh', content: next }], services);
    return result.unchanged;
  }

  it('leaves a copy of a text which differs only in its line ends', async () => {
    expect(await copyOver(Buffer.from('ż\r\n'), Buffer.from('ż\n'))).toEqual(['copy.sh']);
  });

  it.each([
    ['another text', [0x61, 0x0d, 0x0a], [0x62, 0x0a]],
    ['a zero byte', [0x00, 0x0d, 0x0a], [0x00, 0x0a]],
    ['bytes which are no UTF-8', [0xff, 0x0d, 0x0a], [0xff, 0x0a]],
  ])('compares a copy with %s byte for byte', async (_name, current, next) => {
    await expect(copyOver(Buffer.from(current), Buffer.from(next))).rejects.toThrow(
      'copy.sh. Use --force'
    );
  });

  it('rolls back earlier writes when a later write fails', async () => {
    const files: Record<string, string> = { 'first.md': 'old' };
    const { services, writeFile, rm } = createServices(files);
    writeFile.mockImplementation(async (path: string, content: string) => {
      if (path === 'second.md') {
        throw new Error('disk full');
      }
      files[path] = content;
    });

    await expect(
      executeWritePlan(
        [
          { path: 'first.md', content: 'new' },
          { path: 'second.md', content: 'new' },
        ],
        services,
        { force: true }
      )
    ).rejects.toThrow('disk full');

    expect(files['first.md']).toBe('old');
    expect(rm).not.toHaveBeenCalledWith('first.md', expect.anything());
  });

  it('removes a partially written new file after a write failure', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);
    writeFile.mockImplementation(async (path: string, content: string) => {
      files[path] = content.slice(0, 1);
      throw new Error('disk full');
    });

    await expect(
      executeWritePlan([{ path: 'partial.md', content: 'new' }], services)
    ).rejects.toThrow('disk full');

    expect(files['partial.md']).toBeUndefined();
  });

  it('reports rollback failures with the original write error', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile, rm } = createServices(files);
    writeFile.mockRejectedValue(new Error('disk full'));
    rm.mockRejectedValue(new Error('permission denied'));

    await expect(
      executeWritePlan([{ path: 'partial.md', content: 'new' }], services)
    ).rejects.toThrow('disk full. Rollback failed for 1 operation(s).');
  });

  it('reports temporary-file cleanup failures', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile, rm } = createServices(files);
    services.fs.rename = vi.fn().mockResolvedValue(undefined);
    writeFile.mockImplementation(async (path: string, content: string) => {
      if (path.startsWith('second.md.tmp-')) {
        throw new Error('disk full');
      }
      files[path] = content;
    });
    rm.mockRejectedValue(new Error('permission denied'));

    await expect(
      executeWritePlan(
        [
          { path: 'first.md', content: 'new' },
          { path: 'second.md', content: 'new' },
        ],
        services
      )
    ).rejects.toThrow('disk full. Rollback failed for 2 operation(s).');
  });

  it('reports failure to restore an updated file', async () => {
    const files: Record<string, string> = { 'first.md': 'old' };
    const { services, writeFile } = createServices(files);
    writeFile.mockImplementation(async (path: string, content: string) => {
      if (path === 'second.md') {
        throw new Error('disk full');
      }
      if (path === 'first.md' && content === 'old') {
        throw new Error('restore denied');
      }
      files[path] = content;
    });

    await expect(
      executeWritePlan(
        [
          { path: 'first.md', content: 'new' },
          { path: 'second.md', content: 'new' },
        ],
        services,
        { force: true }
      )
    ).rejects.toThrow('disk full. Rollback failed for 1 operation(s).');
  });

  it('reports unavailable cleanup for a failed new file', async () => {
    const files: Record<string, string> = {};
    const { services, writeFile } = createServices(files);
    services.fs.rm = undefined;
    writeFile.mockRejectedValue(new Error('disk full'));

    await expect(
      executeWritePlan([{ path: 'partial.md', content: 'new' }], services)
    ).rejects.toThrow('disk full. Rollback failed for 1 operation(s).');
  });
});

// Windows has no bit for programs
describe.skipIf(process.platform === 'win32')('executeWritePlan with file modes', () => {
  const originalCwd = process.cwd();
  const script = Buffer.from('#!/bin/sh\necho old\n');
  let projectDir: string;

  beforeEach(async () => {
    projectDir = await mkdtemp(join(tmpdir(), 'promptscript-modes-'));
    process.chdir(projectDir);
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    await rm(projectDir, { recursive: true, force: true });
  });

  async function modeOf(path: string): Promise<number> {
    return (await stat(path)).mode & 0o777;
  }

  it('restores the mode of a script after a failed write', async () => {
    await writeFile('run.sh', script);
    await chmod('run.sh', 0o755);
    const services = createDefaultServices();
    const { rename } = services.fs;
    const failing: typeof rename = async (from, to) => {
      if (to === 'second.md') throw new Error('disk full');
      await rename!(from, to);
    };

    const run = executeWritePlan(
      [
        { path: 'run.sh', content: Buffer.from('new') },
        { path: 'second.md', content: 'new' },
      ],
      { ...services, fs: { ...services.fs, rename: failing } },
      { force: true }
    );

    await expect(run).rejects.toThrow('disk full');
    expect(await readFile('run.sh')).toEqual(script);
    expect(await modeOf('run.sh')).toBe(0o755);
  });

  it.each([
    { name: 'less', old: 0o755, other: 0o600, last: 0o600 },
    { name: 'more', old: 0o600, other: 0o755, last: 0o600 },
    { name: 'other', old: 0o640, other: 0o604, last: 0o600 },
  ])('goes back with no more rights when somebody sets $name', async ({ old, other, last }) => {
    await writeFile('run.sh', script);
    await chmod('run.sh', old);
    const services = createDefaultServices();
    const { rename } = services.fs;
    const failing: typeof rename = async (from, to) => {
      if (to === 'second.md') {
        await chmod('run.sh', other);
        throw new Error('disk full');
      }
      await rename!(from, to);
    };

    const run = executeWritePlan(
      [
        { path: 'run.sh', content: Buffer.from('new') },
        { path: 'second.md', content: 'new' },
      ],
      { ...services, fs: { ...services.fs, rename: failing } },
      { force: true }
    );

    await expect(run).rejects.toThrow('disk full');
    expect(await readFile('run.sh')).toEqual(script);
    expect(await modeOf('run.sh')).toBe(last);
  });

  it.each(['600', '664', '444'])('keeps the mode %s of a file which it replaces', async (octal) => {
    const mode = Number.parseInt(octal, 8);
    await writeFile('a.yaml', 'old');
    await chmod('a.yaml', mode);

    await executeWritePlan([{ path: 'a.yaml', content: 'new' }], createDefaultServices(), {
      force: true,
    });

    expect(await readFile('a.yaml', 'utf-8')).toBe('new');
    expect(await modeOf('a.yaml')).toBe(mode);
  });

  it.each([
    { octal: '600', next: { mode: 0o755 } },
    { octal: '444', next: { mode: 0o755 } },
    { octal: '444', next: {} },
    { octal: '400', next: {} },
  ])('puts back a text with the mode $octal, after one with $next', async ({ octal, next }) => {
    const mode = Number.parseInt(octal, 8);
    await writeFile('run.sh', script);
    await chmod('run.sh', mode);
    const services = createDefaultServices();
    const { rename, writeFile: write } = services.fs;
    const during: number[] = [];
    const fs = {
      ...services.fs,
      rename: (async (from, to) => {
        if (to === 'second.md') throw new Error('disk full');
        await rename!(from, to);
      }) as typeof rename,
      writeFile: (async (path, ...rest) => {
        if (path === 'run.sh') during.push(await modeOf('run.sh'));
        await write(path, ...rest);
      }) as typeof write,
    };
    const plan = [
      { path: 'run.sh', content: 'new', ...next },
      { path: 'second.md', content: 'new' },
    ];

    const run = executeWritePlan(plan, { ...services, fs }, { force: true });

    await expect(run).rejects.toThrow('disk full');
    expect(during).toEqual([mode | 0o200]);
    expect(await readFile('run.sh')).toEqual(script);
    expect(await modeOf('run.sh')).toBe(mode);
  });

  it.each([
    { octal: '600', next: 0o700 },
    { octal: '644', next: 0o755 },
    { octal: '755', next: 0o755 },
  ])('sets and restores a mode without a rename, old: $octal', async ({ octal, next }) => {
    const mode = Number.parseInt(octal, 8);
    await writeFile('run.sh', script);
    await chmod('run.sh', mode);
    const services = createDefaultServices();
    const { writeFile: write } = services.fs;
    const during: number[] = [];
    const fs = {
      ...services.fs,
      rename: undefined,
      writeFile: (async (path, ...rest) => {
        if (path === 'second.md') {
          during.push(await modeOf('run.sh'));
          throw new Error('disk full');
        }
        await write(path, ...rest);
      }) as typeof write,
    };
    const plan = [
      { path: 'run.sh', content: 'new', mode: 0o755 },
      { path: 'second.md', content: 'new' },
    ];

    const run = executeWritePlan(plan, { ...services, fs } as unknown as typeof services, {
      force: true,
    });

    await expect(run).rejects.toThrow('disk full');
    expect(during).toEqual([next]);
    expect(await readFile('run.sh')).toEqual(script);
    expect(await modeOf('run.sh')).toBe(mode);
  });

  it.each([
    { old: 0o600, last: 0o700 },
    { old: 0o640, last: 0o750 },
    { old: 0o644, last: 0o755 },
    { old: 0o555, last: 0o555 },
  ])('lets those run a replaced script who can read it, old: $old', async ({ old, last }) => {
    await writeFile('run.sh', script);
    await chmod('run.sh', old);

    await executeWritePlan(
      [{ path: 'run.sh', content: 'new', mode: 0o755 }],
      createDefaultServices(),
      { force: true }
    );

    expect(await readFile('run.sh', 'utf-8')).toBe('new');
    expect(await modeOf('run.sh')).toBe(last);
  });

  it.each([0o700, 0o666])('writes a file again which is gone, with its mode %s', async (mode) => {
    await writeFile('run.sh', script);
    await chmod('run.sh', mode);
    const services = createDefaultServices();
    const { writeFile: write } = services.fs;
    const fs = {
      ...services.fs,
      rename: undefined,
      writeFile: (async (path, ...rest) => {
        if (path === 'second.md') {
          await rm('run.sh');
          throw new Error('disk full');
        }
        await write(path, ...rest);
      }) as typeof write,
    };
    const plan = ['run.sh', 'second.md'].map((path) => ({ path, content: 'new' }));

    const run = executeWritePlan(plan, { ...services, fs } as unknown as typeof services, {
      force: true,
    });

    await expect(run).rejects.toThrow(/^disk full$/);
    expect(await readFile('run.sh')).toEqual(script);
    expect(await modeOf('run.sh')).toBe(mode);
  });

  it('puts back the mode of a file also when its text cannot be written', async () => {
    await writeFile('run.sh', script);
    await chmod('run.sh', 0o444);
    const services = createDefaultServices();
    const { rename, writeFile: write } = services.fs;
    const fs = {
      ...services.fs,
      rename: (async (from, to) => {
        if (to === 'second.md') throw new Error('first problem');
        await rename!(from, to);
      }) as typeof rename,
      writeFile: (async (path, ...rest) => {
        if (path === 'run.sh') throw new Error('disk full');
        await write(path, ...rest);
      }) as typeof write,
    };
    const plan = ['run.sh', 'second.md'].map((path) => ({ path, content: 'new' }));

    const run = executeWritePlan(plan, { ...services, fs }, { force: true });

    await expect(run).rejects.toThrow('Rollback failed for 1 operation(s)');
    expect(await modeOf('run.sh')).toBe(0o444);
  });

  it('restores the bytes of a text in another encoding after a failed write', async () => {
    const text = Buffer.from([0x43, 0x61, 0x66, 0xe9]);
    await writeFile('first.md', text);
    const services = createDefaultServices();
    const { rename } = services.fs;
    const failing: typeof rename = async (from, to) => {
      if (to === 'second.md') throw new Error('disk full');
      await rename!(from, to);
    };

    const run = executeWritePlan(
      [
        { path: 'first.md', content: 'new' },
        { path: 'second.md', content: 'new' },
      ],
      { ...services, fs: { ...services.fs, rename: failing } },
      { force: true }
    );

    await expect(run).rejects.toThrow('disk full');
    expect(await readFile('first.md')).toEqual(text);
  });

  it('counts a script which cannot run as a changed file', async () => {
    await writeFile('run.sh', script);
    await chmod('run.sh', 0o644);
    const plan = [{ path: 'run.sh', content: script, mode: 0o755 }];
    const services = createDefaultServices();

    await expect(executeWritePlan(plan, services)).rejects.toThrow(
      'Refusing to overwrite existing files: run.sh'
    );
    expect(await modeOf('run.sh')).toBe(0o644);

    const forced = await executeWritePlan(plan, services, { force: true });
    expect(forced.updated).toEqual(['run.sh']);
    expect(await modeOf('run.sh')).toBe(0o755);

    const again = await executeWritePlan(plan, services);
    expect(again.unchanged).toEqual(['run.sh']);
  });
});
