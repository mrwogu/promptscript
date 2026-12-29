import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  findGeneratedSkillCopies,
  findStaleManifestFiles,
  GENERATED_MANIFEST_FILE,
  hashContent,
  type GeneratedManifest,
} from '../generated-manifest.js';

// The tests can run as root, so a file mode does not make a file unreadable.
vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>();
  return {
    ...actual,
    readFile: vi.fn((...args: Parameters<typeof actual.readFile>) =>
      String(args[0]).endsWith('locked.md')
        ? Promise.reject(Object.assign(new Error('permission denied'), { code: 'EACCES' }))
        : actual.readFile(...args)
    ),
  };
});

const directories: string[] = [];
const SKILL = '.agents/skills/alpha';

/** The files of a copy whose source is gone, with one resource beside its SKILL.md. */
async function staleFiles(
  name: string,
  create: (path: string) => Promise<unknown>
): Promise<string[] | undefined> {
  const root = await mkdtemp(join(tmpdir(), 'promptscript-left-'));
  directories.push(root);
  await mkdir(join(root, SKILL), { recursive: true });
  await writeFile(join(root, SKILL, 'SKILL.md'), 'Text.\n');
  await create(join(root, SKILL, name));
  const manifest: GeneratedManifest = {
    version: 1,
    files: {
      [`${SKILL}/SKILL.md`]: { sha256: hashContent('Text.\n'), origin: 'copy', source: 'gone.md' },
      [`${SKILL}/${name}`]: { sha256: hashContent('R.\n') },
    },
  };
  // SKILL.md is planned, so only the resource can be a left file.
  const stale = await findStaleManifestFiles(
    manifest,
    new Set([`${SKILL}/SKILL.md`]),
    root,
    {},
    {
      directories: ['.agents/skills/'],
      read: [],
      inline: new Set(),
      from: new Map(),
      written: new Set(),
    }
  );
  return stale.orphaned;
}

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('an unedited copy', () => {
  it.each([
    ['r.md', true],
    ['locked.md', false],
  ])('has only files that can be read: %s', async (name, expected) => {
    // Discovery reports real paths, and macOS links the temp folder.
    const root = await realpath(await mkdtemp(join(tmpdir(), 'promptscript-unedited-')));
    directories.push(root);
    await mkdir(join(root, SKILL), { recursive: true });
    await writeFile(join(root, SKILL, 'SKILL.md'), 'Text.\n');
    await writeFile(join(root, SKILL, name), 'R.\n');
    const files = {
      [`${SKILL}/SKILL.md`]: { sha256: hashContent('Text.\n'), origin: 'copy' },
      [`${SKILL}/${name}`]: { sha256: hashContent('R.\n') },
    };
    await writeFile(join(root, GENERATED_MANIFEST_FILE), JSON.stringify({ version: 1, files }));

    const { isCopyOfSource, isUneditedCopy } = await findGeneratedSkillCopies(root);

    const path = join(root, SKILL, 'SKILL.md');
    expect(isCopyOfSource?.(path, 'Text.\n')).toBe(true);
    expect(isUneditedCopy?.(path, 'Text.\n')).toBe(expected);
    expect(isUneditedCopy?.(path, 'Edited since.\n')).toBe(false);
  });
});

describe('the files left beside a kept copy', () => {
  it('counts a file that cannot be read', async () => {
    expect(await staleFiles('locked.md', (path) => writeFile(path, 'R.\n'))).toEqual([SKILL]);
  });

  it.each<[string, (path: string) => Promise<unknown>]>([
    ['is absent', () => Promise.resolve()],
    ['is a directory', (path) => mkdir(path)],
    ['is a symlink', (path) => symlink('SKILL.md', path)],
  ])('ignores a listed path that %s', async (_, create) => {
    expect(await staleFiles('r.md', create)).toBeUndefined();
  });
});
