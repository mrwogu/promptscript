import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import type { Dirent } from 'node:fs';
import type * as Fs from 'node:fs/promises';
import type * as Path from 'node:path';
import { tmpdir } from 'node:os';
import type { ObjectContent, Value } from '@promptscript/core';
import { parse } from '@promptscript/parser';
import { resolveNativeSkills } from '../skills.js';

const slashes = vi.hoisted(
  () =>
    (path: string): string =>
      path.replaceAll('\\', '/')
);

// Paths with backslashes, as on Windows. Only absolute ones keep slashes, to be found on the disk.
vi.mock('node:path', async (importOriginal) => {
  const path = await importOriginal<typeof Path>();
  return {
    ...path,
    sep: '\\',
    basename: path.win32.basename,
    dirname: (file: string): string => path.dirname(slashes(file)).replaceAll('/', '\\'),
    relative: (from: string, to: string): string =>
      path.relative(slashes(from), slashes(to)).replaceAll('/', '\\'),
    resolve: (...parts: string[]): string => path.resolve(...parts.map(slashes)),
  };
});

// The disk of Windows takes both
vi.mock('node:fs/promises', async (importOriginal) => {
  const fs = await importOriginal<typeof Fs>();
  const readdir = (path: string, options: { withFileTypes: true }): Promise<Dirent[]> =>
    fs.readdir(slashes(path), options);
  const realpath = (path: string): Promise<string> => fs.realpath(slashes(path));
  return { ...fs, readdir, realpath };
});

describe('skill files with the paths of Windows', () => {
  let root: string;

  beforeEach(async () => {
    root = await realpath(await mkdtemp(`${tmpdir()}/prs-windows-paths-`));
    await mkdir(`${root}/skills/s/references`, { recursive: true });
    await writeFile(
      `${root}/skills/s/SKILL.md`,
      '---\nname: s\ndescription: d\n---\n\nText of the file.\n'
    );
    await writeFile(`${root}/skills/s/references/rules.md`, 'Rules.\n');
  });

  afterEach(() => rm(root, { recursive: true, force: true }));

  async function skillOf(file: string): Promise<Record<string, Value>> {
    const { ast } = parse('@meta { id: "t" syntax: "1.7.0" }\n@skills { s: { description: "d" } }');
    const resolved = await resolveNativeSkills(ast!, `${root}/registry`, file);
    const block = resolved.blocks.find(({ name }) => name === 'skills');
    return (block?.content as ObjectContent).properties['s'] as Record<string, Value>;
  }

  it('reads the SKILL.md beside a .prs file in a skills folder', async () => {
    const skill = await skillOf(`${root}/skills/base.prs`);

    expect(skill['content']).toMatchObject({ value: 'Text of the file.' });
  });

  it('gives found resources a path with slashes', async () => {
    const skill = await skillOf(`${root}/skills/base.prs`);

    expect(skill['resources']).toEqual([
      expect.objectContaining({ relativePath: 'references/rules.md' }),
    ]);
  });
});
