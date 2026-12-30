import type * as Path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { assertLinksStayInRepository } from '../repository-files.js';

/** The links of the clone by their folder and name, all without a target. */
const links = vi.hoisted(() => new Map<string, Map<string, string>>());

vi.mock('node:path', async (importOriginal) => {
  const { win32 } = await importOriginal<typeof Path>();
  return { ...win32, default: win32 };
});

vi.mock('node:fs/promises', () => {
  const entry = (name: string, isLink: boolean): object => ({
    name,
    isDirectory: () => !isLink,
    isSymbolicLink: () => isLink,
  });
  const key = (path: string): string => path.replaceAll('\\', '/');
  return {
    readdir: async (folder: string) => [
      ...[...(links.get(key(folder))?.keys() ?? [])].map((name) => entry(name, true)),
      ...[...links.keys()]
        .filter((other) => other.slice(0, other.lastIndexOf('/')) === key(folder))
        .map((other) => entry(other.slice(other.lastIndexOf('/') + 1), false)),
    ],
    readlink: async (path: string) => {
      const [, folder, name] = /^(.*)\/([^/]*)$/.exec(key(path))!;
      return links.get(folder!)!.get(name!);
    },
    realpath: async (path: string) => {
      if (path === ROOT) return ROOT;
      throw new Error('ENOENT');
    },
  };
});

// A folder can come with slashes, while the joined paths below it have backslashes
const ROOT = 'C:/work/clone';

describe('links of a checkout without a target, with the paths of Windows', () => {
  beforeEach(() => links.clear());

  const check = (folder: string, target: string): Promise<void> => {
    links.set(ROOT, new Map());
    links.set(folder, new Map([['later.prs', target]]));
    return assertLinksStayInRepository(ROOT);
  };

  it.each([
    [ROOT, String.raw`..\clone\x.prs`],
    [ROOT, '../clone/x.prs'],
    [ROOT, String.raw`..\other\x.prs`],
    [ROOT, String.raw`C:\work\clone\x.prs`],
    [ROOT, String.raw`\work\x.prs`],
    [`${ROOT}/sub`, String.raw`..\..\other\x.prs`],
    [`${ROOT}/sub`, String.raw`..\.git\x.prs`],
  ])('refuses in %s a link to %s', async (folder, target) => {
    await expect(check(folder, target)).rejects.toThrow('later.prs links outside the repository');
  });

  it.each([
    [ROOT, String.raw`sub\x.prs`],
    [`${ROOT}/sub`, String.raw`..\x.prs`],
    [`${ROOT}/sub`, './x.prs'],
  ])('accepts in %s a link to %s', async (folder, target) => {
    await expect(check(folder, target)).resolves.toBeUndefined();
  });
});
