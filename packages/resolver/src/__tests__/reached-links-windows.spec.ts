import type * as Fs from 'node:fs';
import type * as Path from 'node:path';
import { sep } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isReachedInRepository } from '../repository-files.js';

/** The files and folders by their path in small letters, a link with its target. */
const disk = vi.hoisted(() => new Map<string, string | undefined>());

vi.mock('node:path', async (importOriginal) => {
  const { win32 } = await importOriginal<typeof Path>();
  return { ...win32, default: win32 };
});

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  const key = (path: string): string => path.replaceAll('/', '\\').toLowerCase();
  return {
    ...fs,
    existsSync: (path: string) => disk.has(key(path)),
    lstatSync: (path: string) =>
      disk.has(key(path)) ? { isSymbolicLink: () => disk.get(key(path)) !== undefined } : undefined,
    readlinkSync: (path: string) => disk.get(key(path)),
    // The system writes the letter of the drive in upper case
    realpathSync: (path: string) => path.replace(/^c:/, 'C:'),
  };
});

const REPOSITORY = String.raw`c:\Work\repo`;
const PROJECT = String.raw`c:\Work\repo\project`;

describe('isReachedInRepository with the paths of Windows', () => {
  beforeEach(() => {
    disk.clear();
    for (const path of ['.git', 'project', String.raw`project\a.prs`, 'b.prs']) {
      disk.set([REPOSITORY.toLowerCase(), path].join(sep), undefined);
    }
  });

  const isReached = (target: string): boolean => {
    const link = String.raw`c:\Work\repo\project\link.prs`;
    disk.set(link.toLowerCase(), target);
    return isReachedInRepository(link, PROJECT);
  };

  it.each([
    String.raw`c:\Work\repo\project\a.prs`,
    String.raw`C:\Work\repo\project\a.prs`,
    String.raw`C:\WORK\Repo\b.prs`,
    'C:/work/repo/b.prs',
    String.raw`..\b.prs`,
  ])('follows a link to %s', (target) => {
    expect(isReached(target)).toBe(true);
  });

  it.each([
    String.raw`C:\Work\repository\b.prs`,
    String.raw`D:\Work\repo\b.prs`,
    String.raw`C:\work\repo\..\other.prs`,
    String.raw`C:\work\repo\.git`,
    String.raw`\\host\share\b.prs`,
  ])('refuses a link to %s', (target) => {
    expect(isReached(target)).toBe(false);
  });
});
