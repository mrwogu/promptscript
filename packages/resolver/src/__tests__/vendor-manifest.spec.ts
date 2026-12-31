import { afterEach, describe, expect, it, vi } from 'vitest';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import {
  chmod,
  mkdtemp,
  mkdir,
  realpath,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { delimiter, join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import {
  VENDOR_GIT_DIR,
  VENDOR_MANIFEST_FILE,
  getVendorRepositoryRelativePath,
  getVendoredRepositoryPath,
  hasFilesOfFolder,
  hasLostExecutableBit,
  hashVendorRepository,
  isValidVendorManifest,
  loadVendorManifest,
  resolveVendoredRepository,
  verifyGitRepositoryCheckout,
  verifyVendoredGitRepository,
  type VendorManifest,
} from '../vendor-manifest.js';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return { ...actual, mkdir: vi.fn(actual.mkdir) };
});

const tempDirectories: string[] = [];
const execFileAsync = promisify(execFile);

interface FakeGitOptions {
  isolatedPath?: boolean;
}

async function createTempDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'prs-vendor-manifest-'));
  tempDirectories.push(directory);
  return directory;
}

async function initializeVendoredGitRepository(directory: string): Promise<string> {
  await execFileAsync('git', ['init', directory]);
  await execFileAsync('git', ['-C', directory, 'add', '.']);
  await execFileAsync(
    'git',
    [
      '-C',
      directory,
      '-c',
      'user.name=PromptScript Tests',
      '-c',
      'user.email=tests@promptscript.dev',
      'commit',
      '-m',
      'fixture',
    ],
    { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }
  );
  const result = await execFileAsync('git', ['-C', directory, 'rev-parse', 'HEAD']);
  await rename(join(directory, '.git'), join(directory, VENDOR_GIT_DIR));
  return result.stdout.trim();
}

async function withFakeGit(
  script: string,
  callback: () => Promise<void>,
  options: FakeGitOptions = {}
): Promise<void> {
  const fakeGitDirectory = await createTempDirectory();
  const fakeGitPath = join(fakeGitDirectory, 'git');
  const realGitPath = (await execFileAsync('which', ['git'])).stdout.trim();
  await writeFile(
    fakeGitPath,
    `#!/bin/sh
# Resolve the subcommand by name so scripts do not depend on git flag positions.
subcommand=''
for arg in "$@"; do
  case "$arg" in
    ls-tree|rev-parse|hash-object) subcommand="$arg"; break ;;
  esac
done
${script}
exec "${realGitPath}" "$@"
`
  );
  await chmod(fakeGitPath, 0o755);

  const originalPath = process.env['PATH'];
  process.env['PATH'] = options.isolatedPath
    ? fakeGitDirectory
    : originalPath
      ? `${fakeGitDirectory}${delimiter}${originalPath}`
      : fakeGitDirectory;
  try {
    await callback();
  } finally {
    if (originalPath === undefined) {
      delete process.env['PATH'];
    } else {
      process.env['PATH'] = originalPath;
    }
  }
}

afterEach(async () => {
  await Promise.all(
    tempDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  );
});

describe('vendor manifest', () => {
  it('maps supported Git URL forms to a portable repository path', () => {
    expect(getVendorRepositoryRelativePath('https://github.com/acme/base.git')).toBe(
      'github.com/acme/base'
    );
    expect(getVendorRepositoryRelativePath('git@github.com:acme/base.git')).toBe(
      'github.com/acme/base'
    );
    expect(getVendorRepositoryRelativePath('github.com/acme/base')).toBe('github.com/acme/base');
    expect(getVendorRepositoryRelativePath('https://git.example.com:8443/acme/base.git')).toBe(
      'git.example.com_8443/acme/base'
    );
  });

  it('gives a repository of another depth a folder of its own', () => {
    const outer = getVendorRepositoryRelativePath('https://gitlab.com/group/project');
    const nested = getVendorRepositoryRelativePath('https://gitlab.com/group/project/other');
    const deeper = getVendorRepositoryRelativePath('https://gitlab.com/group/project/other/more');

    expect(outer).toBe('gitlab.com/group/project');
    expect(nested).toMatch(/^_nested\/other-[0-9a-f]{16}$/);
    expect(deeper).toMatch(/^_nested\/more-[0-9a-f]{16}$/);
  });

  it('gives all URL forms of a nested repository one folder', () => {
    const path = getVendorRepositoryRelativePath('https://gitlab.com/group/project/other.git');

    for (const url of [
      'https://gitlab.com/group/project/other',
      'https://gitlab.com/group/project/other/',
      'git@gitlab.com:group/project/other.git',
      'gitlab.com/group/project/other',
    ]) {
      expect(getVendorRepositoryRelativePath(url)).toBe(path);
    }
  });

  it('keeps nested repositories with the same name apart', () => {
    const paths = [
      'https://gitlab.com/group/a/base',
      'https://gitlab.com/group/b/base',
      'https://gitlab.com:8443/group/a/base',
      'https://example.com/group/a/base',
    ].map(getVendorRepositoryRelativePath);

    expect(new Set(paths).size).toBe(paths.length);
  });

  it.each(['file', '_nested'])('does not mix a host named %s with that folder', (host) => {
    expect(getVendorRepositoryRelativePath(`https://${host}/acme/base`)).toMatch(
      /^_nested\/base-[0-9a-f]{16}$/
    );
  });

  it.each(['FILE', '_NESTED'])('ignores the case of a host named %s in an ssh:// URL', (host) => {
    expect(getVendorRepositoryRelativePath(`ssh://git@${host}/acme/base`)).toMatch(
      /^_nested\/base-[0-9a-f]{16}$/
    );
  });

  it('gives a nested repository a safe folder name', () => {
    expect(getVendorRepositoryRelativePath('https://gitlab.com/a/b/my%20rules')).toMatch(
      /^_nested\/my-20rules-[0-9a-f]{16}$/
    );
  });

  describe('the folder of a repository in a vendor directory', () => {
    const manifestWith = (repoUrl: string, path: string): VendorManifest => ({
      version: 1,
      dependencies: {
        [repoUrl]: { version: 'v1.0.0', commit: 'a'.repeat(40), integrity: 'sha256-test', path },
      },
    });

    it.each([
      ['https://gitlab.com/group/team/base', 'gitlab.com/group/team/base'],
      ['https://dev.azure.com/org/project/_git/repo', 'dev.azure.com/org/project/_git/repo'],
      ['https://git.example.com:8443/group/team/base', 'git.example.com_8443/group/team/base'],
      ['https://file/acme/base', 'file/acme/base'],
    ])('is the old one of %s when the manifest names it', (repoUrl, old) => {
      expect(getVendoredRepositoryPath(manifestWith(repoUrl, old), repoUrl)).toBe(old);
    });

    it('is the old one for another URL form of the repository', () => {
      const old = 'gitlab.com/group/team/base';
      const manifest = manifestWith('git@gitlab.com:group/team/base.git', old);

      expect(getVendoredRepositoryPath(manifest, 'git@gitlab.com:group/team/base.git')).toBe(old);
    });

    it.each([
      ['there is no manifest', null],
      ['the manifest names the new one', 'new'],
      ['the manifest names the folder of another repository', 'gitlab.com/group/team/other'],
    ])('is the new one when %s', (_name, path) => {
      const repoUrl = 'https://gitlab.com/group/team/base';
      const current = getVendorRepositoryRelativePath(repoUrl);
      const manifest = path && manifestWith(repoUrl, path === 'new' ? current : path);

      expect(getVendoredRepositoryPath(manifest || null, repoUrl)).toBe(current);
    });
  });

  it('rejects a URL which cannot be parsed, without its user part', () => {
    expect(() =>
      getVendorRepositoryRelativePath('https://user:s3cret@example.com:99999/acme/base')
    ).toThrow(/^Invalid Git repository URL: (?!.*s3cret)/);
  });

  it('rejects repository URLs that can escape or collide at the host root', () => {
    expect(() => getVendorRepositoryRelativePath('https://github.com/acme/../outside.git')).toThrow(
      'Invalid Git repository URL'
    );
    expect(() => getVendorRepositoryRelativePath('https://github.com/repo.git')).toThrow(
      'Invalid Git repository URL'
    );
    expect(() => getVendorRepositoryRelativePath('://invalid')).toThrow(
      'Invalid Git repository URL'
    );
  });

  it('validates every manifest object boundary and metadata field', () => {
    expect(isValidVendorManifest(null)).toBe(false);
    expect(isValidVendorManifest([])).toBe(false);
    expect(isValidVendorManifest({ version: 1, dependencies: [] })).toBe(false);
    expect(isValidVendorManifest({ version: 1, dependencies: { repo: null } })).toBe(false);
    expect(
      isValidVendorManifest({
        version: 1,
        dependencies: {
          repo: { commit: 1, integrity: 'hash', path: 'repo/path', version: 'v1' },
        },
      })
    ).toBe(false);
    expect(
      isValidVendorManifest({
        version: 1,
        dependencies: {
          repo: { commit: 'commit', integrity: 1, path: 'repo/path', version: 'v1' },
        },
      })
    ).toBe(false);
    expect(
      isValidVendorManifest({
        version: 1,
        dependencies: {
          repo: { commit: 'commit', integrity: 'hash', path: 1, version: 'v1' },
        },
      })
    ).toBe(false);
    expect(
      isValidVendorManifest({
        version: 1,
        dependencies: {
          repo: { commit: 'commit', integrity: 'hash', path: 'repo/path', version: 1 },
        },
      })
    ).toBe(false);
    expect(
      isValidVendorManifest({
        version: 1,
        dependencies: {
          repo: {
            commit: 'commit',
            integrity: 'hash',
            path: 'repo/path',
            version: 'v1',
          },
        },
      })
    ).toBe(true);
  });

  it('rejects malformed manifests', async () => {
    const vendorDir = await createTempDirectory();
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), '{"version":1}');

    await expect(loadVendorManifest(vendorDir)).rejects.toThrow('Invalid vendor manifest');
  });

  it('preserves the JSON parse error as the invalid manifest cause', async () => {
    const vendorDir = await createTempDirectory();
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), '{');

    await expect(loadVendorManifest(vendorDir)).rejects.toMatchObject({
      cause: expect.any(SyntaxError),
    });
  });

  it('returns null when the manifest or its parent directory does not exist', async () => {
    const vendorDir = await createTempDirectory();
    const missingParentVendorDir = join(vendorDir, 'missing-parent', 'vendor');

    await expect(loadVendorManifest(vendorDir)).resolves.toBeNull();
    await expect(loadVendorManifest(missingParentVendorDir)).resolves.toBeNull();
    await expect(
      resolveVendoredRepository(vendorDir, 'https://github.com/acme/base', 'v1.0.0', null)
    ).resolves.toBeNull();
  });

  it('hashes nested files deterministically and excludes retained Git metadata', async () => {
    const repositoryDir = await createTempDirectory();
    await mkdir(join(repositoryDir, 'nested'));
    await mkdir(join(repositoryDir, VENDOR_GIT_DIR));
    await writeFile(join(repositoryDir, 'b.prs'), 'b');
    await writeFile(join(repositoryDir, 'a.prs'), 'a');
    await writeFile(join(repositoryDir, 'Beta.prs'), 'beta');
    await writeFile(join(repositoryDir, 'nested', 'c.prs'), 'c');
    await writeFile(join(repositoryDir, VENDOR_GIT_DIR, 'ignored'), 'first');
    const firstHash = await hashVendorRepository(repositoryDir);
    await writeFile(join(repositoryDir, VENDOR_GIT_DIR, 'ignored'), 'second');

    await expect(hashVendorRepository(repositoryDir)).resolves.toBe(firstHash);
  });

  it('rejects a non-directory retained Git metadata entry while hashing', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, VENDOR_GIT_DIR), 'not a directory');

    await expect(hashVendorRepository(repositoryDir)).rejects.toThrow(
      'Invalid vendor Git metadata directory'
    );
  });

  it.skipIf(process.platform === 'win32')(
    'rejects unsupported filesystem entries while hashing',
    async () => {
      const repositoryDir = await createTempDirectory();
      const pipePath = join(repositoryDir, 'named-pipe');
      await execFileAsync('mkfifo', [pipePath]);

      await expect(hashVendorRepository(repositoryDir)).rejects.toThrow(
        'Unsupported vendor repository entry'
      );
    }
  );

  it('maps a file URL to one segment named after the repository and a path hash', () => {
    const path = getVendorRepositoryRelativePath('file:///srv/registries/base.git');

    expect(path).toMatch(/^file\/base-[0-9a-f]{16}$/);
    expect(getVendorRepositoryRelativePath('file:///srv/registries/base.git/')).toBe(path);
    expect(getVendorRepositoryRelativePath('file://localhost/srv/registries/base.git')).toBe(path);
    expect(getVendorRepositoryRelativePath('file:///srv/other/base.git')).not.toBe(path);
    expect(getVendorRepositoryRelativePath('file:///srv/registries/base')).not.toBe(path);
  });

  it.each([
    ['file:///repo', 'repo'],
    ['file:///C:/a/b', 'b'],
    ['file:///srv/my%20registry', 'my-20registry'],
    ['file:///srv/.git', 'repository'],
    ['file:///srv/..git', 'repository'],
  ])('maps %s to a safe directory name', (repoUrl, name) => {
    const path = getVendorRepositoryRelativePath(repoUrl);

    expect(path.replace(/-[0-9a-f]{16}$/, '')).toBe(`file/${name}`);
  });

  it('limits the repository name of a local vendor path', () => {
    const path = getVendorRepositoryRelativePath(`file:///srv/${'n'.repeat(300)}.git`);

    expect(path).toMatch(/^file\/n{64}-[0-9a-f]{16}$/);
  });

  it('applies the name limit to the percent-encoded name', () => {
    const path = getVendorRepositoryRelativePath(`file:///srv/${'\u4e2d'.repeat(30)}`);

    expect(path.replace(/^file\/(.*)-[0-9a-f]{16}$/, '$1')).toHaveLength(64);
  });

  it('rejects a file URL with no path and keeps the mapping of file URLs with a host', () => {
    expect(() => getVendorRepositoryRelativePath('file:///')).toThrow('Invalid Git repository URL');
    expect(getVendorRepositoryRelativePath('file://server/share/repo.git')).toBe(
      'server/share/repo'
    );
  });

  it.each(['https://github.com/acme/base', 'file:///srv/registries/base.git'])(
    'resolves an exact vendored repository of %s',
    async (repoUrl) => {
      const vendorDir = await createTempDirectory();
      const path = getVendorRepositoryRelativePath(repoUrl);
      const repositoryDir = join(vendorDir, path);
      await mkdir(repositoryDir, { recursive: true });
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      const integrity = await hashVendorRepository(repositoryDir);
      const manifest: VendorManifest = {
        version: 1,
        dependencies: {
          [repoUrl]: { version: 'v1.0.0', commit, integrity, path },
        },
      };
      await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

      await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', commit)).resolves.toBe(
        repositoryDir
      );
    }
  );

  it.skipIf(process.platform === 'win32')(
    'streams large Git tree output while validating a checkout',
    async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      const objectId = (
        await execFileAsync('git', ['-C', repositoryDir, 'hash-object', '--no-filters', 'base.prs'])
      ).stdout.trim();
      await withFakeGit(
        `
if [ "$subcommand" = "ls-tree" ]; then
  index=0
  while [ "$index" -lt 20000 ]; do
    printf '100644 blob %s\tbase.prs\\000' '${objectId}'
    index=$((index + 1))
  done
  exit 0
fi
`,
        async () => {
          await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
        }
      );
    }
  );

  it.skipIf(process.platform === 'win32')(
    'reports streamed Git tree process failures',
    async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);

      await withFakeGit(
        `
if [ "$subcommand" = "rev-parse" ]; then
  /bin/rm "$0"
fi
`,
        async () => {
          await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
            'Failed to run git ls-tree'
          );
        },
        { isolatedPath: true }
      );
    }
  );

  it.skipIf(process.platform === 'win32')(
    'rejects failed and malformed streamed Git tree output',
    async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      const objectId = (
        await execFileAsync('git', ['-C', repositoryDir, 'hash-object', '--no-filters', 'base.prs'])
      ).stdout.trim();
      const cases = [
        {
          script: `
if [ "$subcommand" = "ls-tree" ]; then
  "${process.execPath}" -e 'process.stderr.write("x".repeat(70000), () => process.exit(7))'
  exit $?
fi
`,
          expected: '[stderr truncated]',
        },
        {
          script: `
if [ "$subcommand" = "ls-tree" ]; then
  "${process.execPath}" -e 'process.stdout.write("x".repeat(1048577))'
  exit $?
fi
`,
          expected: 'record exceeds',
        },
        {
          script: `
if [ "$subcommand" = "ls-tree" ]; then
  printf '100644 blob %s\tbase.prs' '${objectId}'
  exit 0
fi
`,
          expected: 'unterminated record',
        },
        {
          script: `
if [ "$subcommand" = "ls-tree" ]; then
  printf '100600 blob %s\tbase.prs\\000' '${objectId}'
  exit 0
fi
`,
          expected: 'Unsupported Git tree mode',
        },
      ];

      for (const testCase of cases) {
        await withFakeGit(testCase.script, async () => {
          await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
            testCase.expected
          );
        });
      }
    }
  );

  it.skipIf(process.platform === 'win32')(
    'uses the Git of the absolute PATH entries only',
    async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      // Without this section the config of the repository is not read with Git
      await writeFile(
        join(repositoryDir, VENDOR_GIT_DIR, 'config'),
        '\n[extensions]\n\tworktreeConfig = false\n',
        { flag: 'a' }
      );
      const other = await createTempDirectory();
      await writeFile(join(other, 'git'), '#!/bin/sh\ntouch "$0.started"\nexit 1\n');
      await chmod(join(other, 'git'), 0o755);
      vi.stubEnv(
        'PATH',
        `${relative(process.cwd(), other)}${delimiter}${process.env['PATH'] ?? ''}`
      );

      try {
        await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
      } finally {
        vi.unstubAllEnvs();
      }

      expect(existsSync(join(other, 'git.started'))).toBe(false);
    }
  );

  it('rejects worktree changes even when the editable manifest hash is updated', async () => {
    const vendorDir = await createTempDirectory();
    const repoUrl = 'https://github.com/acme/base';
    const path = getVendorRepositoryRelativePath(repoUrl);
    const repositoryDir = join(vendorDir, path);
    await mkdir(repositoryDir, { recursive: true });
    const filePath = join(repositoryDir, 'base.prs');
    await writeFile(filePath, '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(filePath, '@meta { id: "modified" }');
    const integrity = await hashVendorRepository(repositoryDir);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: { version: 'v1.0.0', commit, integrity, path },
      },
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', commit)).rejects.toThrow(
      'contents do not match commit'
    );
  });

  it.skipIf(process.platform === 'win32')(
    'accepts a lost executable bit in vendored repositories only',
    async () => {
      const repositoryDir = await createTempDirectory();
      const scriptPath = join(repositoryDir, 'run.sh');
      await writeFile(scriptPath, '#!/bin/sh\n');
      await chmod(scriptPath, 0o755);
      const commit = await initializeVendoredGitRepository(repositoryDir);
      await chmod(scriptPath, 0o644);

      await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
      expect(hasLostExecutableBit(await realpath(scriptPath))).toBe(true);
      const checkout = verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, commit);
      await expect(checkout).rejects.toThrow('executable modes do not match');

      await chmod(scriptPath, 0o755);
      await verifyVendoredGitRepository(repositoryDir, commit);
      expect(hasLostExecutableBit(await realpath(scriptPath))).toBe(false);
    }
  );

  it.skipIf(process.platform === 'win32')('rejects an added executable bit', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'a.md'), 'a\n');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await chmod(join(repositoryDir, 'a.md'), 0o755);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'executable modes do not match'
    );
  });

  it.each([
    ['CRLF', 'one\ntwo\n', 'one\r\ntwo\r\n'],
    ['LF', 'one\r\ntwo\r\n', 'one\ntwo\n'],
  ])('names the line endings when Git has changed them to %s', async (_name, before, after) => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'a.md'), before);
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(join(repositoryDir, 'a.md'), after);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'line endings of a.md'
    );

    await writeFile(join(repositoryDir, 'a.md'), `${after}three`);
    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      /do not match commit [0-9a-f]+$/
    );
  });

  it('makes a missing refs folder in a vendored repository only', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'a.md'), 'a\n');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const gitDir = join(repositoryDir, VENDOR_GIT_DIR);
    await writeFile(join(gitDir, 'HEAD'), `${commit}\n`);
    await rm(join(gitDir, 'refs'), { recursive: true });

    await expect(
      verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, commit)
    ).rejects.toThrow();
    expect(existsSync(join(gitDir, 'refs'))).toBe(false);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it('accepts a refs folder which another run has made in between', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'a.md'), 'a\n');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const refs = join(repositoryDir, VENDOR_GIT_DIR, 'refs');
    await writeFile(join(repositoryDir, VENDOR_GIT_DIR, 'HEAD'), `${commit}\n`);
    await rm(refs, { recursive: true });
    vi.mocked(mkdir).mockImplementationOnce(async () => {
      mkdirSync(refs);
      throw Object.assign(new Error('exists'), { code: 'EEXIST' });
    });

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it('names the refs folder which cannot be made', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'a.md'), 'a\n');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const refs = join(repositoryDir, VENDOR_GIT_DIR, 'refs');
    await rm(refs, { recursive: true });
    const cause = Object.assign(new Error('denied'), { code: 'EACCES' });
    vi.mocked(mkdir).mockRejectedValueOnce(cause);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toMatchObject({
      message: `Cannot create the missing folder ${refs}. Run 'prs vendor sync'.`,
      cause,
    });
    expect(existsSync(refs)).toBe(false);
  });

  it('rejects invalid retained Git metadata directories', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, VENDOR_GIT_DIR), 'not a directory');

    await expect(
      verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, 'a'.repeat(40))
    ).rejects.toThrow('Invalid vendor Git metadata directory');
  });

  it('rejects Git object alternates', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const infoDir = join(repositoryDir, VENDOR_GIT_DIR, 'objects', 'info');
    await mkdir(infoDir, { recursive: true });
    await writeFile(join(infoDir, 'alternates'), '/tmp/external-objects');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Git object alternates'
    );
  });

  it('rejects Git HTTP alternates', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const infoDir = join(repositoryDir, VENDOR_GIT_DIR, 'objects', 'info');
    await writeFile(join(infoDir, 'http-alternates'), 'https://example.com/objects');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Git HTTP alternates'
    );
  });

  it('rejects Git common directories', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const gitDir = join(repositoryDir, VENDOR_GIT_DIR);
    await writeFile(join(gitDir, 'commondir'), '../shared-git');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Git common directories'
    );
  });

  it('rejects a checkout at a different commit', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await initializeVendoredGitRepository(repositoryDir);

    await expect(verifyVendoredGitRepository(repositoryDir, 'a'.repeat(40))).rejects.toThrow(
      'commit does not match'
    );
  });

  it('rejects non-blob Git tree entries', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const firstCommit = await initializeVendoredGitRepository(repositoryDir);
    const gitDir = join(repositoryDir, VENDOR_GIT_DIR);
    const commonArgs = [`--git-dir=${gitDir}`, `--work-tree=${repositoryDir}`];
    await execFileAsync('git', [
      ...commonArgs,
      'update-index',
      '--add',
      '--cacheinfo',
      `160000,${firstCommit},nested`,
    ]);
    await execFileAsync(
      'git',
      [
        ...commonArgs,
        '-c',
        'user.name=PromptScript Tests',
        '-c',
        'user.email=tests@promptscript.dev',
        'commit',
        '-m',
        'add gitlink',
      ],
      { env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } }
    );
    const result = await execFileAsync('git', [...commonArgs, 'rev-parse', 'HEAD']);

    await expect(verifyVendoredGitRepository(repositoryDir, result.stdout.trim())).rejects.toThrow(
      'Unsupported Git tree entry'
    );
  });

  it('accepts tracked symbolic links to repository files', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await symlink('base.prs', join(repositoryDir, 'linked.prs'));
    const commit = await initializeVendoredGitRepository(repositoryDir);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
    await expect(hashVendorRepository(repositoryDir)).resolves.toMatch(/^sha256-/);
  });

  it('rejects symbolic links that escape the repository', async () => {
    const fixtureDir = await createTempDirectory();
    const repositoryDir = join(fixtureDir, 'repository');
    await mkdir(repositoryDir);
    await writeFile(join(fixtureDir, 'outside.prs'), '@meta { id: "outside" }');
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await symlink('../outside.prs', join(repositoryDir, 'linked.prs'));
    const commit = await initializeVendoredGitRepository(repositoryDir);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Symbolic links must resolve inside vendor repositories'
    );
  });

  it('rejects symbolic links targeting retained Git metadata', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await symlink(`${VENDOR_GIT_DIR}/config`, join(repositoryDir, 'linked'));
    const commit = await initializeVendoredGitRepository(repositoryDir);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Symbolic links must resolve inside vendor repositories'
    );
  });

  it('rejects symbolic links targeting untracked files', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await symlink('untracked.prs', join(repositoryDir, 'linked.prs'));
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(join(repositoryDir, 'untracked.prs'), '@meta { id: "untracked" }');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Symbolic links must target tracked regular files'
    );
  });

  it('rejects symbolic links targeting directories', async () => {
    const repositoryDir = await createTempDirectory();
    const targetDir = join(repositoryDir, 'target');
    await mkdir(targetDir);
    await writeFile(join(targetDir, 'base.prs'), '@meta { id: "base" }');
    await symlink('target', join(repositoryDir, 'linked'));
    const commit = await initializeVendoredGitRepository(repositoryDir);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Symbolic links must resolve to regular files'
    );
  });

  it('rejects retargeted symbolic links', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await writeFile(join(repositoryDir, 'other.prs'), '@meta { id: "other" }');
    const linkPath = join(repositoryDir, 'linked.prs');
    await symlink('base.prs', linkPath);
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await unlink(linkPath);
    await symlink('other.prs', linkPath);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'contents do not match commit'
    );
  });

  it('rejects tracked symbolic links replaced by regular files', async () => {
    const repositoryDir = await createTempDirectory();
    const filePath = join(repositoryDir, 'linked.prs');
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await symlink('base.prs', filePath);
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await unlink(filePath);
    await writeFile(filePath, '@meta { id: "replacement" }');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'symbolic links do not match commit'
    );
  });

  it('rejects worktree symlinks after validating the Git tree', async () => {
    const repositoryDir = await createTempDirectory();
    const filePath = join(repositoryDir, 'base.prs');
    await writeFile(filePath, '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await unlink(filePath);
    await symlink(join(repositoryDir, 'missing.prs'), filePath);

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Symbolic links are not allowed'
    );
  });

  it.skipIf(process.platform === 'win32')(
    'rejects unsupported worktree entries after validating the Git tree',
    async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      await execFileAsync('mkfifo', [join(repositoryDir, 'named-pipe')]);

      await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
        'Unsupported vendor repository entry'
      );
    }
  );

  it('rejects untracked worktree files', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(join(repositoryDir, 'extra.prs'), '@meta { id: "extra" }');

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'contents do not match commit'
    );
  });

  it('permits explicitly allowed untracked worktree files', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(join(repositoryDir, '.allowed'), 'metadata');

    await expect(
      verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, commit, new Set(['.allowed']))
    ).resolves.toBeUndefined();
  });

  it('rejects stale and missing manifest entries', async () => {
    const vendorDir = await createTempDirectory();
    const manifest: VendorManifest = { version: 1, dependencies: {} };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(
      resolveVendoredRepository(vendorDir, 'https://github.com/acme/base', 'v1.0.0', 'a'.repeat(40))
    ).rejects.toThrow('missing from the manifest');
  });

  it('rejects manifest entries with the wrong version or repository path', async () => {
    const vendorDir = await createTempDirectory();
    const repoUrl = 'https://github.com/acme/base';
    const path = getVendorRepositoryRelativePath(repoUrl);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v2.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-test',
          path: 'github.com/acme/other',
        },
      },
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', null)).rejects.toThrow(
      'out of sync'
    );
    manifest.dependencies[repoUrl] = {
      ...manifest.dependencies[repoUrl]!,
      version: 'v1.0.0',
      path: `${path}-wrong`,
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));
    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', null)).rejects.toThrow(
      'Invalid vendor manifest path for https://github.com/acme/base. Run `prs vendor sync`.'
    );
  });

  it('rejects vendored paths that escape through symlinks', async () => {
    const parentDir = await createTempDirectory();
    const vendorDir = join(parentDir, 'vendor');
    const outsideDir = join(parentDir, 'outside');
    const repoUrl = 'https://github.com/acme/base';
    const path = getVendorRepositoryRelativePath(repoUrl);
    await mkdir(join(vendorDir, 'github.com', 'acme'), { recursive: true });
    await mkdir(outsideDir);
    await symlink(outsideDir, join(vendorDir, path));
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-test',
          path,
        },
      },
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', null)).rejects.toThrow(
      'escapes the vendor directory'
    );
  });

  it('rejects vendored paths that are files or missing', async () => {
    const vendorDir = await createTempDirectory();
    const repoUrl = 'https://github.com/acme/base';
    const path = getVendorRepositoryRelativePath(repoUrl);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v1.0.0',
          commit: 'a'.repeat(40),
          integrity: 'sha256-test',
          path,
        },
      },
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', null)).rejects.toThrow(
      'Vendored dependency is missing'
    );
    await mkdir(join(vendorDir, 'github.com', 'acme'), { recursive: true });
    await writeFile(join(vendorDir, path), 'not a directory');
    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', null)).rejects.toThrow(
      'Vendored dependency is not a directory'
    );
  });

  it('rejects a manifest integrity mismatch after Git verification', async () => {
    const vendorDir = await createTempDirectory();
    const repoUrl = 'https://github.com/acme/base';
    const path = getVendorRepositoryRelativePath(repoUrl);
    const repositoryDir = join(vendorDir, path);
    await mkdir(repositoryDir, { recursive: true });
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    const manifest: VendorManifest = {
      version: 1,
      dependencies: {
        [repoUrl]: {
          version: 'v1.0.0',
          commit,
          integrity: 'sha256-wrong',
          path,
        },
      },
    };
    await writeFile(join(vendorDir, VENDOR_MANIFEST_FILE), JSON.stringify(manifest));

    await expect(resolveVendoredRepository(vendorDir, repoUrl, 'v1.0.0', commit)).rejects.toThrow(
      'contents do not match the manifest'
    );
  });

  it('rejects symbolic links while hashing repository content', async () => {
    const vendorDir = await createTempDirectory();
    const repositoryDir = join(vendorDir, 'repo');
    await mkdir(repositoryDir);
    await symlink(join(vendorDir, 'outside'), join(repositoryDir, 'linked'));

    await expect(hashVendorRepository(repositoryDir)).rejects.toThrow('Symbolic links');
  });

  it('rejects symbolic links in retained Git metadata', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await symlink(tmpdir(), join(repositoryDir, VENDOR_GIT_DIR, 'external'));

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'vendor Git metadata'
    );
  });

  const verifyWithAllowPartial = (repositoryDir: string, commit: string) =>
    verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, commit, new Set(), {
      allowPartial: true,
    });

  describe.skipIf(process.platform === 'win32')('Git calls with allowPartial', () => {
    const originalPath = process.env['PATH'];

    afterEach(() => {
      process.env['PATH'] = originalPath;
    });

    it.each([
      { entry: '.', tracked: true },
      { entry: '.', tracked: false },
      { entry: '', tracked: true },
      { entry: '', tracked: false },
    ])(
      'uses the Git of the user with "$entry" in PATH (tracked file: $tracked)',
      async ({ entry, tracked }) => {
        const repositoryDir = await createTempDirectory();
        const marker = join(await createTempDirectory(), 'started');
        const addFile = async (): Promise<void> => {
          await writeFile(join(repositoryDir, 'git'), `#!/bin/sh\ntouch '${marker}'\n`);
          await chmod(join(repositoryDir, 'git'), 0o755);
        };
        await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
        if (tracked) await addFile();
        const commit = await initializeVendoredGitRepository(repositoryDir);
        if (!tracked) await addFile();
        process.env['PATH'] = `${entry}${delimiter}${originalPath}`;

        const verified = verifyWithAllowPartial(repositoryDir, commit);

        await (tracked
          ? expect(verified).resolves.toBeUndefined()
          : expect(verified).rejects.toThrow('do not match commit'));
        expect(existsSync(marker)).toBe(false);
      }
    );

    it('finds an untracked file without a list of the missing files', async () => {
      const repositoryDir = await createTempDirectory();
      const marker = join(await createTempDirectory(), 'listed');
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      await writeFile(join(repositoryDir, 'extra.prs'), '@meta { id: "extra" }');

      await withFakeGit(`case "$*" in *ls-files*) touch '${marker}' ;; esac`, async () => {
        await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
          'do not match commit'
        );
      });

      expect(existsSync(marker)).toBe(false);
    });

    it.each(['absolute', 'relative'])(
      'finds a missing file from a subfolder (%s path)',
      async (kind) => {
        const absolute = await createTempDirectory();
        await mkdir(join(absolute, 'sub'));
        await writeFile(join(absolute, 'base.prs'), '@meta { id: "base" }');
        await writeFile(join(absolute, 'sub', 'other.prs'), '@meta { id: "other" }');
        const commit = await initializeVendoredGitRepository(absolute);
        await unlink(join(absolute, 'base.prs'));
        const repositoryDir = kind === 'absolute' ? absolute : relative(process.cwd(), absolute);
        // Only the call which lists files starts in the subfolder
        const startInSubfolder =
          kind === 'absolute'
            ? `case "$*" in *ls-files*) cd '${join(absolute, 'sub')}' ;; esac`
            : '';

        await withFakeGit(startInSubfolder, async () => {
          await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
            'do not match commit'
          );
        });
      }
    );

    it('accepts a complete checkout with a relative path', async () => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);

      await expect(
        verifyWithAllowPartial(relative(process.cwd(), repositoryDir), commit)
      ).resolves.toBeUndefined();
    });
  });

  it('finds a missing file of a folder, whatever the index says', async () => {
    const directory = await createTempDirectory();
    const git = (...args: string[]): void => {
      execFileSync('git', ['-C', directory, ...args], { stdio: 'pipe' });
    };
    for (const folder of ['a', 'ab', '[b]']) {
      await mkdir(join(directory, folder));
      await writeFile(join(directory, folder, 'file.txt'), folder);
    }
    git('init', '-q');
    git('add', '-A');
    git('update-index', '--add', '--cacheinfo', `160000,${'1'.repeat(40)},a/module`);
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 't');
    git('update-index', '--skip-worktree', '[b]/file.txt', 'ab/file.txt');
    await unlink(join(directory, '[b]', 'file.txt'));
    await unlink(join(directory, 'ab', 'file.txt'));

    const complete = await Promise.all(
      ['a', '[b]', 'ab', 'absent', ''].map((folder) => hasFilesOfFolder(directory, folder))
    );

    expect(complete).toEqual([true, false, false, true, false]);
  });

  it.runIf(process.platform === 'linux')('finds a file whose name is not UTF-8', async () => {
    const directory = await createTempDirectory();
    const git = (...args: string[]): void => {
      execFileSync('git', ['-C', directory, ...args], { stdio: 'pipe' });
    };
    await mkdir(join(directory, 'a'));
    const file = Buffer.concat([Buffer.from(join(directory, 'a', 'caf')), Buffer.from([0xe9])]);
    await writeFile(file, 'text');
    git('init', '-q');
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 't');

    const whilePresent = await hasFilesOfFolder(directory, 'a');
    await unlink(file);
    const whileMissing = await hasFilesOfFolder(directory, 'a');

    expect([whilePresent, whileMissing]).toEqual([true, false]);
  });

  it('accepts partial clone metadata for registry caches with allowPartial', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[remote "origin"]\n\tpromisor = true\n\tpartialclonefilter = blob:none\n',
      { flag: 'a' }
    );

    // Registry caches are cloned with a blob filter, so partial metadata is
    // expected there, while vendored code must still reject it outright.
    await expect(verifyWithAllowPartial(repositoryDir, commit)).resolves.toBeUndefined();
    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'partial Git object sources'
    );
  });

  it('accepts worktree config from sparse registry cache clones with allowPartial', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = true\n',
      { flag: 'a' }
    );
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config.worktree'),
      '[core]\n\tsparseCheckout = true\n\tsparseCheckoutCone = true\n'
    );

    // `git clone --sparse` sets worktreeConfig and stores the sparseCheckout
    // flags in config.worktree, so registry cache verification must accept both.
    await expect(verifyWithAllowPartial(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it('rejects external includes in the main Git config', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[include]\n\tpath = /etc/gitconfig\n',
      { flag: 'a' }
    );

    await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
      'External or partial Git object sources'
    );
  });

  it.each(['worktreeConfig', 'worktreeConfig = yes', 'worktreeConfig = on', 'worktreeConfig = 1'])(
    'recognizes Git boolean syntax for %s',
    async (setting) => {
      const repositoryDir = await createTempDirectory();
      await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      await writeFile(
        join(repositoryDir, VENDOR_GIT_DIR, 'config'),
        `\n[extensions]\n\t${setting}\n`,
        { flag: 'a' }
      );
      await writeFile(
        join(repositoryDir, VENDOR_GIT_DIR, 'config.worktree'),
        '[include]\n\tpath = /etc/gitconfig\n'
      );

      await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
        'External or partial Git object sources'
      );
      await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
        'External or partial Git object sources'
      );
    }
  );

  it('accepts disabled worktree config', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = false\n',
      { flag: 'a' }
    );
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config.worktree'),
      '[include]\n\tpath = /etc/gitconfig\n'
    );

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it('rejects invalid worktree config booleans', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = invalid\n',
      { flag: 'a' }
    );

    await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
      'Invalid Git worktree config extension'
    );
  });

  it('accepts worktree config without a config.worktree file', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = true\n',
      { flag: 'a' }
    );

    await expect(verifyWithAllowPartial(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it('rejects oversized config.worktree even with allowPartial', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = true\n',
      { flag: 'a' }
    );
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config.worktree'),
      `# ${'x'.repeat(1024 * 1024)}\n`
    );

    await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
      'Git worktree config exceeds'
    );
  });

  it('rejects external includes in worktree config even with allowPartial', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = true\n',
      { flag: 'a' }
    );
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config.worktree'),
      '[include]\n\tpath = /etc/gitconfig\n'
    );

    await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
      'External or partial Git object sources'
    );
  });

  it('accepts sparse checkouts missing tracked files with allowPartial', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    await writeFile(join(repositoryDir, 'extra.prs'), '@meta { id: "extra" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await execFileAsync('git', [
      `--git-dir=${join(repositoryDir, VENDOR_GIT_DIR)}`,
      `--work-tree=${repositoryDir}`,
      'update-index',
      '--skip-worktree',
      'extra.prs',
    ]);
    await rm(join(repositoryDir, 'extra.prs'));

    await expect(
      verifyGitRepositoryCheckout(repositoryDir, VENDOR_GIT_DIR, commit)
    ).rejects.toThrow('contents do not match');
    await expect(verifyWithAllowPartial(repositoryDir, commit)).resolves.toBeUndefined();
  });

  it.each(['extra.prs', 'skills'])(
    'rejects a file which is missing in a sparse checkout with allowPartial: %s',
    async (removed) => {
      const repositoryDir = await createTempDirectory();
      await mkdir(join(repositoryDir, 'skills'));
      await writeFile(join(repositoryDir, 'extra.prs'), '@meta { id: "extra" }');
      await writeFile(join(repositoryDir, 'skills', 'a.txt'), 'a');
      const commit = await initializeVendoredGitRepository(repositoryDir);
      await rm(join(repositoryDir, removed), { recursive: true });

      await expect(verifyWithAllowPartial(repositoryDir, commit)).rejects.toThrow(
        'contents do not match'
      );
    }
  );

  it('rejects worktree-specific Git configuration', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      '\n[extensions]\n\tworktreeConfig = true\n',
      { flag: 'a' }
    );

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'External or partial Git object sources'
    );
  });

  it('rejects oversized Git config before invoking verification commands', async () => {
    const repositoryDir = await createTempDirectory();
    await writeFile(join(repositoryDir, 'base.prs'), '@meta { id: "base" }');
    const commit = await initializeVendoredGitRepository(repositoryDir);
    await writeFile(
      join(repositoryDir, VENDOR_GIT_DIR, 'config'),
      `\n# ${'x'.repeat(1024 * 1024)}\n`,
      { flag: 'a' }
    );

    await expect(verifyVendoredGitRepository(repositoryDir, commit)).rejects.toThrow(
      'Vendor Git config exceeds'
    );
  });

  it('fails closed when an interrupted vendor backup exists', async () => {
    const parentDir = await createTempDirectory();
    const vendorDir = join(parentDir, 'vendor');
    await mkdir(join(parentDir, 'vendor.backup-123-456'));

    await expect(loadVendorManifest(vendorDir)).rejects.toThrow('Vendor update was interrupted');
  });
});
