import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GIT_SPEC_LIMITS } from '../../__tests__/git-limits.js';
import { registryPublishCommand } from '../registry/publish.js';

const originalPath = process.env['PATH'];

describe.skipIf(process.platform === 'win32')('prs registry publish with Git', () => {
  let root: string;
  let registry: string;

  const gitIn = (cwd: string, ...args: string[]): string =>
    execFileSync('git', args, {
      cwd,
      encoding: 'utf-8',
      stdio: 'pipe',
      env: { HOME: join(root, 'home'), PATH: originalPath, GIT_CONFIG_NOSYSTEM: '1' },
      ...GIT_SPEC_LIMITS,
    }).trim();
  const addProgram = async (path: string, ...lines: string[]): Promise<void> => {
    await writeFile(path, ['#!/bin/sh', ...lines, ''].join('\n'));
    await chmod(path, 0o755);
  };
  const publish = async (): Promise<void> => {
    await registryPublishCommand(registry, { force: true, message: 'publish' });
    expect(process.exitCode ?? 0).toBe(0);
  };
  const remoteFiles = (): string[] =>
    gitIn(join(root, 'remote.git'), 'ls-tree', '--name-only', 'main').split('\n');

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'prs-publish-')));
    registry = join(root, 'registry');
    await mkdir(join(root, 'home'));
    await writeFile(
      join(root, 'home/.gitconfig'),
      '[user]\n  name = t\n  email = t@t.invalid\n[push]\n  autoSetupRemote = true\n'
    );
    gitIn(root, 'init', '--quiet', '--bare', '--initial-branch=main', 'remote.git');
    gitIn(root, 'init', '--quiet', '--initial-branch=main', 'registry');
    gitIn(registry, 'remote', 'add', 'origin', join(root, 'remote.git'));
    await writeFile(join(registry, 'base.prs'), '@meta { id: "base" syntax: "1.0.0" }\n');
    for (const name of Object.keys(process.env)) {
      if (name.startsWith('GIT_')) vi.stubEnv(name, undefined);
    }
    vi.stubEnv('HOME', join(root, 'home'));
    vi.stubEnv('XDG_CONFIG_HOME', join(root, 'home/.config'));
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.exitCode = undefined;
    await rm(root, { recursive: true, force: true });
  });

  it.each(['.', ''])('uses the Git of the user with the PATH entry "%s"', async (entry) => {
    await addProgram(join(registry, 'git'), `touch '${root}/started'`, 'exit 1');
    vi.stubEnv('PATH', `${entry}${delimiter}${originalPath}`);

    await publish();

    expect(remoteFiles()).toEqual(['base.prs', 'git']);
    expect(existsSync(join(root, 'started'))).toBe(false);
  });

  it('works on the registry inside a Git hook of another repository', async () => {
    const other = join(root, 'other');
    gitIn(root, 'init', '--quiet', 'other');
    vi.stubEnv('GIT_DIR', join(other, '.git'));
    vi.stubEnv('GIT_INDEX_FILE', join(other, '.git/index'));

    await publish();

    expect(remoteFiles()).toEqual(['base.prs']);
    expect(existsSync(join(other, '.git/index'))).toBe(false);
    expect(gitIn(other, 'for-each-ref')).toBe('');
  });

  it('signs, runs the hooks and reaches the credential helper of the user', async () => {
    const bin = join(root, 'bin');
    await mkdir(bin);
    await addProgram(
      join(bin, 'sign'),
      'cat > /dev/null',
      'echo "[GNUPG:] SIG_CREATED D" >&2',
      String.raw`printf "%s\n" "-----BEGIN PGP SIGNATURE-----" "signed" "-----END PGP SIGNATURE-----"`
    );
    await addProgram(join(bin, 'git-credential-spec'), 'echo username=u', 'echo password=p');
    await addProgram(
      join(registry, '.git/hooks/pre-commit'),
      `printf 'protocol=https\\nhost=example.com\\n\\n' | git credential fill > '${root}/credential'`,
      `echo "$PROBE_VARIABLE" > '${root}/variable'`
    );
    await addProgram(join(registry, '.git/hooks/pre-push'), `touch '${root}/pushed'`);
    await writeFile(
      join(root, 'home/.gitconfig'),
      '[commit]\n  gpgSign = true\n[gpg]\n  program = sign\n[credential]\n  helper = spec\n',
      { flag: 'a' }
    );
    vi.stubEnv('PATH', `${bin}${delimiter}${originalPath}`);
    vi.stubEnv('PROBE_VARIABLE', 'passed on');

    await publish();

    expect(gitIn(registry, 'cat-file', '-p', 'HEAD')).toContain('BEGIN PGP SIGNATURE');
    expect(await readFile(join(root, 'credential'), 'utf-8')).toContain('username=u');
    expect(await readFile(join(root, 'variable'), 'utf-8')).toBe('passed on\n');
    expect(existsSync(join(root, 'pushed'))).toBe(true);
  });
});
