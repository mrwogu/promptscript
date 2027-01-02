import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import LZString from 'lz-string';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const FENCE = '```';
const SCRIPT = resolve(__dirname, 'add-playground-links.mts');
const LOADER = '@swc-node/register/esm-register';
const TIMEOUT = 60_000;

let root: string;

function fence(code: string, name?: string): string {
  const marker = name === undefined ? '' : `<!-- playground-link-file: ${name} -->\n\n`;
  return `${marker}${FENCE}promptscript\n${code}\n${FENCE}\n\n`;
}

function file(id: string, rest: string): string {
  return `@meta { id: "${id}" syntax: "1.0.0" }\n\n${rest}`;
}

function run(
  pages: Record<string, string>,
  ...args: string[]
): { status: number | null; output: string } {
  for (const [name, content] of Object.entries(pages)) {
    writeFileSync(join(root, 'docs', name), content);
  }
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', LOADER, SCRIPT, ...args],
    {
      cwd: root,
      encoding: 'utf-8',
      env: { ...process.env, SWC_NODE_PROJECT: resolve(__dirname, '../tsconfig.base.json') },
    }
  );
  return { status, output: stdout + stderr };
}

/** Names of the files which each badge of a page opens. */
function badgeFiles(name: string): string[][] {
  const page = readFileSync(join(root, 'docs', name), 'utf-8');
  return [...page.matchAll(/\?s=([^"]+)"/g)].map(([, state]) => {
    const { files } = JSON.parse(LZString.decompressFromEncodedURIComponent(state!)) as {
      files: Array<{ path: string }>;
    };
    return files.map(({ path }) => path);
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'playground-links-'));
  mkdirSync(join(root, 'docs'));
  // The loader looks for packages in the folder where the script runs
  symlinkSync(resolve(__dirname, '../node_modules'), join(root, 'node_modules'), 'junction');
  writeFileSync(join(root, 'README.md'), '# Test\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('playground links', () => {
  it(
    'open the marked files of a marked file too',
    () => {
      const page =
        fence(file('app', '@inherit ./base\n\n@identity { """App""" }')) +
        fence(file('base', '@inherit ./rules\n\n@identity { """Base""" }'), 'base.prs') +
        fence(file('rules', '@identity { """Rules""" }'), 'rules.prs');

      const { status } = run({ 'page.md': page });

      expect(status).toBe(0);
      expect(badgeFiles('page.md')).toEqual([
        ['example.prs', 'base.prs', 'rules.prs'],
        ['example.prs', 'rules.prs'],
        ['example.prs'],
      ]);
    },
    TIMEOUT
  );

  it(
    'end with an error for a broken page, after all pages',
    () => {
      const code = file('a', '@identity { """A""" }');

      const { status, output } = run({
        'a-broken.md': fence(code, 'base.prs') + fence(code, 'base.prs'),
        'b-good.md': fence(code),
      });

      expect(status).toBe(1);
      expect(output).toContain('a-broken.md');
      expect(output).not.toContain('No changes needed');
      expect(badgeFiles('b-good.md')).toEqual([['example.prs']]);
    },
    TIMEOUT
  );

  it(
    'end with an error for a marked file with the name of the example',
    () => {
      const page =
        fence(file('app', '@inherit ./base\n\n@identity { """App""" }')) +
        fence(file('base', '@identity { """Base""" }'), 'example.prs');

      const { status, output } = run({ 'page.md': page }, '--check');

      expect(status).toBe(1);
      expect(output).toContain('page.md');
      expect(output).toContain('choose another one');
    },
    TIMEOUT
  );

  it(
    'leave out the own badge of a file which needs its folder',
    () => {
      const page =
        fence(file('app', '@inherit ./phases/a\n\n@identity { """App""" }')) +
        fence(file('a', '@inherit ./b\n\n@identity { """A""" }'), 'phases/a.prs') +
        fence(file('b', '@identity { """In the folder""" }'), 'phases/b.prs') +
        fence(file('root', '@identity { """Another file""" }'), 'b.prs');

      const { status } = run({ 'page.md': page });

      expect(status).toBe(0);
      expect(badgeFiles('page.md')).toEqual([
        ['example.prs', 'phases/a.prs', 'phases/b.prs'],
        ['example.prs'],
        ['example.prs'],
      ]);
    },
    TIMEOUT
  );
});
