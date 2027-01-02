import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const FENCE = '```';
const SCRIPT = resolve(__dirname, 'add-playground-links.mts');
const TIMEOUT = 60_000;

let root: string;
let page: string;

function fence(text: string): string {
  const code = `@meta { id: "a" syntax: "1.0.0" }\n\n@identity { """${text}""" }`;
  return `${FENCE}promptscript\n${code}\n${FENCE}\n`;
}

function run(...args: string[]): { status: number | null; output: string } {
  const loader = '@swc-node/register/esm-register';
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ['--import', loader, SCRIPT, ...args],
    {
      cwd: root,
      encoding: 'utf-8',
      env: { ...process.env, SWC_NODE_PROJECT: resolve(__dirname, '../tsconfig.base.json') },
    }
  );
  return { status, output: stdout + stderr };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'playground-count-'));
  page = join(root, 'docs', 'page.md');
  mkdirSync(join(root, 'docs'));
  // The loader looks for packages in the folder where the script runs
  symlinkSync(resolve(__dirname, '../node_modules'), join(root, 'node_modules'), 'junction');
  writeFileSync(join(root, 'README.md'), '# Test\n');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('number of playground links in the message', () => {
  it(
    'counts only the links which changed',
    () => {
      writeFileSync(page, `${fence('One')}\n${fence('Two')}`);

      const first = run();
      const second = run();
      const withLinks = readFileSync(page, 'utf-8');
      writeFileSync(page, `${withLinks.replace('"""Two"""', '"""Other"""')}\n${fence('Three')}`);
      const check = run('--check');
      const third = run();
      const clean = run('--clean');

      expect(first.output).toContain('page.md: +2 added\n');
      expect(second.output).toContain('No changes needed');
      expect(check).toMatchObject({ status: 1 });
      expect(check.output).toContain('page.md: +1 added, ~1 updated\n');
      expect(third.output).toContain('page.md: +1 added, ~1 updated\n');
      expect(clean.output).toContain('page.md: -3 removed\n');
    },
    TIMEOUT
  );
});
