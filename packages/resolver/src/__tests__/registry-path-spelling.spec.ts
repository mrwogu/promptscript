import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FileLoader } from '../loader.js';
import { createFileSystemRegistry } from '../registry.js';
import { isRegistryRead, LinkRefusedError } from '../repository-files.js';

const folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-path-spelling-')));
mkdirSync(join(folder, 'Shared'));
/** Only a disk which ignores case has the folder under another name too. */
const ignoresCase = existsSync(join(folder, 'sHARED'));

afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe.skipIf(process.platform === 'win32' || !ignoresCase).each([
  ['a checkout', '.git'],
  ['a vendored copy', '.promptscript-git'],
  ['a plain folder', undefined],
])('a registry path in other letters than on the disk, for %s', (kind, gitFolder) => {
  const base = join(folder, 'Shared', kind.replaceAll(' ', '-'));
  const onDisk = join(base, 'Registry');
  const project = join(base, 'Project');
  const spellings = [
    ['the name', join(base, 'rEGISTRY')],
    ['a folder above', join(folder, 'sHARED', kind.replaceAll(' ', '-'), 'Registry')],
  ] as const;

  beforeAll(() => {
    const files: Record<string, string> = {
      'Registry/@core/base.prs': 'text',
      'Registry/@core/deep/file.prs': 'text',
      'Registry-other/beside.prs': 'secret',
      'outside.prs': 'secret',
      'Project/own.prs': 'secret',
    };
    if (gitFolder) files[`Registry/${gitFolder}/config`] = 'secret';
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(base, name)), { recursive: true });
      writeFileSync(join(base, name), text);
    }
    const links: Record<string, string> = {
      'inside.prs': 'base.prs',
      'inside-absolute.prs': join(onDisk, '@core/base.prs'),
      'inside-other-letters.prs': join(base, 'rEGISTRY/@core/base.prs'),
      'out.prs': '../../outside.prs',
      'out-absolute.prs': join(base, 'outside.prs'),
      'out-other-letters.prs': join(base, 'OUTSIDE.prs'),
      'beside.prs': '../../Registry-other/beside.prs',
      'project.prs': join(base, 'pROJECT/own.prs'),
      'gone.prs': 'nothing.prs',
      'out-folder': '../../Registry-other',
      'git.prs': `../${gitFolder ?? '.git'}/config`,
      'git-other-letters.prs': `../${(gitFolder ?? '.git').toUpperCase()}/CONFIG`,
    };
    for (const [name, target] of Object.entries(links)) {
      symlinkSync(target, join(onDisk, '@core', name));
    }
    linkSync(join(onDisk, '@core/base.prs'), join(onDisk, '@core/deep/hard-link.prs'));
  });

  describe.each(spellings)('in %s', (_name, root) => {
    const loader = (): FileLoader =>
      new FileLoader({ registryPath: root, localPath: project, projectRoot: project });

    it.each([
      '@core/base.prs',
      '@core/BASE.prs',
      '@core/deep/file.prs',
      '@core/deep/hard-link.prs',
      '@core/inside.prs',
      '@core/inside-absolute.prs',
      '@core/inside-other-letters.prs',
    ])('should read %s', async (path) => {
      await expect(loader().load(join(root, path))).resolves.toBe('text');
      await expect(createFileSystemRegistry(root, project).fetch(path)).resolves.toBe('text');
    });

    it('should list the files of a folder', async () => {
      const files = await createFileSystemRegistry(root, project).list('@core/deep');

      expect([...files].sort()).toEqual(['file.prs', 'hard-link.prs']);
    });

    it.each([
      '@core/out.prs',
      '@core/out-absolute.prs',
      '@core/out-other-letters.prs',
      '@core/beside.prs',
      '@core/project.prs',
      '@core/gone.prs',
      '@core/out-folder/beside.prs',
      '@core/git.prs',
      '@core/git-other-letters.prs',
      '@CORE/OUT.prs',
      '.git/config',
      '.GIT/config',
      '.promptscript-git/config',
    ])('should refuse %s', async (path) => {
      expect(isRegistryRead(join(root, path), root, project)).toBe(false);
      await expect(loader().load(join(root, path))).rejects.toThrow('Path traversal detected');
      await expect(createFileSystemRegistry(root, project).fetch(path)).rejects.toThrow(
        LinkRefusedError
      );
    });

    it.each(['../outside.prs', '../OUTSIDE.prs', '../Registry-other/beside.prs'])(
      'should refuse %s, a file beside the registry',
      (path) => {
        expect(isRegistryRead(join(root, path), root, project)).toBe(false);
        expect(() => loader().toAbsolutePath(`@core/../${path}`)).toThrow(
          'Path traversal outside the registry is not allowed'
        );
      }
    );
  });
});
