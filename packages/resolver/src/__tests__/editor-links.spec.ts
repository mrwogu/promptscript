import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import * as core from '@promptscript/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEditorResolver } from '../editor-resolver.js';
import type { ResolverOptions } from '../resolver.js';
import { getVendorRepositoryRelativePath, VENDOR_MANIFEST_FILE } from '../vendor-manifest.js';

vi.mock('@promptscript/core', async (original) => {
  const actual = await original<typeof core>();
  return { ...actual, portableRealpathSync: vi.fn(actual.portableRealpathSync) };
});

const META = '@meta { id: "t" syntax: "1.6.0" }';
const ACME = 'https://github.com/acme/standards';
const COMMIT = '1'.repeat(40);

describe.skipIf(process.platform === 'win32')('the links which an editor finds', () => {
  let root: string;
  let project: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-editor-links-')));
    project = join(root, 'project');
    write('project/.git/HEAD', 'x');
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(name: string, text: string): void {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }

  async function errorsOf(use: string, options: Partial<ResolverOptions> = {}): Promise<string> {
    write('project/project.prs', `${META}\n@use ${use}\n`);
    vi.mocked(core.portableRealpathSync).mockClear();
    const { errors } = await createEditorResolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      projectRoot: project,
      cacheDir: join(root, 'cache'),
      ...options,
    }).resolve(join(project, 'project.prs'));
    return errors.map(({ message }) => message).join();
  }

  const followed = (): string[] =>
    vi.mocked(core.portableRealpathSync).mock.calls.map(([path]) => String(path));

  it.each([
    ['a file', './link', 'link.prs', 'Link not allowed'],
    ['a folder', './link/a', 'link', 'Link not allowed'],
    [
      'a file of the registry',
      '@core/link',
      'registry/@core/link.prs',
      'not a file of the registry',
    ],
  ])('should not follow one out of the project: %s', async (_name, use, name, message) => {
    mkdirSync(dirname(join(project, name)), { recursive: true });
    // Without a target, so an error about a missing file would show that somebody looked
    symlinkSync(join(root, 'elsewhere'), join(project, name));

    expect(await errorsOf(use)).toContain(message);
    expect(followed().filter((path) => path.startsWith(join(project, name)))).toEqual([]);
  });

  it('should still say that the target of one in the project is missing', async () => {
    symlinkSync('absent', join(project, 'link.prs'));

    expect(await errorsOf('./link')).toContain('File not found');
  });

  it('should refuse one which leaves a missing folder with dots', async () => {
    symlinkSync('absent/../../elsewhere', join(project, 'link.prs'));

    expect(await errorsOf('./link')).toContain('Link not allowed');
  });

  it('should not follow the vendor folder out of the project', async () => {
    const vendorDir = join(project, 'vendor');
    symlinkSync(join(root, 'elsewhere'), vendorDir);

    expect(await errorsOf(`${ACME.slice(8)}/a`, { vendorDir })).toContain(
      'The vendor folder leads out of the project'
    );
    expect(followed()).not.toContain(vendorDir);
  });

  it('should not follow a folder on the way to a vendored copy', async () => {
    const path = getVendorRepositoryRelativePath(ACME);
    const dependency = { version: 'latest', commit: COMMIT, path, integrity: 'sha256-x' };
    const manifest = { version: 1, dependencies: { [ACME]: dependency } };
    write(`project/vendor/${VENDOR_MANIFEST_FILE}`, JSON.stringify(manifest));
    const first = join(project, 'vendor', path.split('/')[0]!);
    symlinkSync(join(root, 'elsewhere'), first);

    const errors = await errorsOf(`${ACME.slice(8)}/a`, {
      vendorDir: join(project, 'vendor'),
      lockfile: {
        version: 1,
        dependencies: { [ACME]: { version: 'latest', commit: COMMIT, integrity: 'sha256-x' } },
      },
    });

    expect(errors).toContain('is reached through a link');
  });
});
