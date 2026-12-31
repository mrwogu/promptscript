import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseForEditor } from '@promptscript/parser';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localImportTarget } from './local-import.js';

vi.mock('node:fs', async (importOriginal) => {
  const original = await importOriginal<typeof fs>();
  return {
    ...original,
    existsSync: vi.fn(original.existsSync),
    lstatSync: vi.fn(original.lstatSync),
    realpathSync: Object.assign(vi.fn(original.realpathSync), {
      native: vi.fn(original.realpathSync.native),
    }),
    statSync: vi.fn(original.statSync),
  };
});

describe.skipIf(process.platform === 'win32')('a link out of the project', () => {
  let root: string;

  beforeEach(() => {
    root = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'prs-import-links-')));
    fs.mkdirSync(join(root, 'project'));
    fs.mkdirSync(join(root, 'share'));
    fs.writeFileSync(join(root, 'share', 'base.prs'), '');
  });

  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(['../share', 'absolute'])('is not followed: %s', (written) => {
    const link = join(root, 'project', 'linked');
    fs.symlinkSync(written === 'absolute' ? join(root, 'share') : written, link);
    const [use] = parseForEditor('@use ./linked/base\n').ast.uses;
    vi.clearAllMocks();

    expect(
      localImportTarget(use!.path, join(root, 'project', 'a.prs'), [join(root, 'project')])
    ).toBeUndefined();

    const follows = [fs.existsSync, fs.realpathSync, fs.realpathSync.native, fs.statSync];
    const followed = follows.flatMap((call) => vi.mocked(call).mock.calls.map(([path]) => path));
    const looked = vi.mocked(fs.lstatSync).mock.calls.map(([path]) => path);
    expect(looked).toContain(link);
    const outside = [...followed, ...looked.filter((path) => path !== link)].filter((path) =>
      [link, join(root, 'share')].some((start) => String(path).startsWith(start))
    );
    expect(outside).toEqual([]);
  });
});
