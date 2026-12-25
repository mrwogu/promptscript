/** Imports with a version or a relative path, which `prs lock` and `prs compile` both read. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  compile,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  redirectToHost,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

// The cache of a git registry gets its folder when the module loads, so HOME is set before
const home = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const folder = mkdtempSync(join(tmpdir(), 'prs-lock-home-'));
  process.env['HOME'] = folder;
  return folder;
});

let served: string;
let server: Server;
let project: string;

const emptyCache = async (): Promise<void> => {
  for (const root of ['home', home]) {
    await rm(join(root, '.promptscript'), { recursive: true, force: true });
  }
};

const prs = (name: string, body = ''): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n@standards { ${name}: ["rule ${name}"] }\n`;

async function publishTo(name: string, files: Record<string, string>): Promise<void> {
  const work = join(served, name);
  const git = gitIn(served);
  git('init', '--quiet', '--initial-branch=main', name);
  git('init', '--quiet', '--bare', '--initial-branch=main', `org/${name}.git`);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(work, path, '..'), { recursive: true });
    await writeFile(join(work, path), content);
  }
  gitIn(work)('add', '.');
  gitIn(work)('commit', '--quiet', '-m', 'c');
  gitIn(work)('tag', 'v1.0.0');
  gitIn(work)('push', '--quiet', join(served, `org/${name}.git`), 'main', 'v1.0.0');
}

async function lockThenCompile(): Promise<string> {
  await emptyCache();
  await lock();
  await emptyCache();
  await compile();
  return readFile('CLAUDE.md', 'utf-8');
}

const SKILL = '---\nname: sk\ndescription: d\n---\nPHASE\n';

describe('imports which prs lock and prs compile both read', () => {
  beforeEach(async () => {
    served = await createRepository('prs-imports-');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-imports-project-');
    await redirectToHost(listening.host, ['https://github.com/', 'https://git.example.com/']);
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
    await rm(join(home, '.promptscript'), { recursive: true, force: true });
  });

  it('reads the version of a URL which is used inside @skills', async () => {
    await publishTo('z', { 'sk/SKILL.md': SKILL });
    await writeConfig('registries:', "  '@z': https://github.com/org/z");
    await writeEntry(
      '@skills {\n  @use github.com/org/z/sk@v1.0.0\n  ops: { description: "o" content: "OPS" }\n}'
    );

    await lockThenCompile();

    expect(await readFile('.claude/skills/ops/SKILL.md', 'utf-8')).toContain('PHASE');
  });

  it.each([
    ['./mid', '@org/base.prs', '@org/mid.prs'],
    ['../mid', '@org/sub/base.prs', '@org/mid.prs'],
  ])('reads %s in a file of the git registry', async (path, base, mid) => {
    await publishTo('reg', { [base]: prs('base', `@use ${path}`), [mid]: prs('mid') });
    await writeConfig(
      'registry:',
      '  git:',
      '    url: https://git.example.com/org/reg',
      '    ref: main'
    );
    await writeEntry(`@use ${base.replace('.prs', '')}`);

    expect(await lockThenCompile()).toContain('rule mid');
  });
});
