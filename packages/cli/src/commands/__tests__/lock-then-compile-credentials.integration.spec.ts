/** A password in a repository URL stays out of everything which `prs` writes or prints. */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '@promptscript/resolver';
import { inspectCommand } from '../inspect.js';
import { lockCommand } from '../lock.js';
import {
  clearOutput,
  compile,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  printed,
  readLockfile,
  redirectToHost,
  succeeds,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

const SECRET = 's3cr3t-value';
const ACCOUNT = `https://user:${SECRET}@git.example.com/`;

let served: string;
let server: Server;
let project: string;

async function publishTo(name: string, files: Record<string, string>): Promise<void> {
  const work = join(served, name);
  gitIn(served)('init', '--quiet', '--initial-branch=main', name);
  gitIn(served)('init', '--quiet', '--bare', '--initial-branch=main', `org/${name}.git`);
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(work, path, '..'), { recursive: true });
    await writeFile(join(work, path), content);
  }
  gitIn(work)('add', '.');
  gitIn(work)('-c', 'commit.gpgSign=false', 'commit', '--quiet', '-m', 'c');
  gitIn(work)('push', '--quiet', join(served, `org/${name}.git`), 'main');
}

const prs = (name: string, body: string): string =>
  `@meta { id: "${name}" syntax: "1.0.0" }\n${body}\n`;

const composing = (use: string): string =>
  `@skills {\n  @use ${use}\n  ops: { description: "o" content: "OPS" }\n}`;

const PHASE = '---\nname: sk\ndescription: d\n---\nPHASE\n';

describe('a repository URL with a password', () => {
  beforeEach(async () => {
    served = await createRepository('prs-lock-secret-');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-lock-secret-project-');
    await redirectToHost(listening.host, ['https://git.example.com/', ACCOUNT]);
    await writeConfig(
      'registries:',
      "  '@x': https://git.example.com/org/x",
      `  '@z': ${ACCOUNT}org/z`
    );
    await publishTo('z', { 'sk/SKILL.md': PHASE });
  });

  afterEach(async () => {
    server.close();
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  it.each([
    ['the project', composing('@z/sk')],
    ['a registry file', '@use @x/a'],
  ])('is not in what an inline use in %s gives', async (_name, entry) => {
    await publishTo('x', { 'a.prs': prs('a', composing('@z/sk')) });
    await writeEntry(entry);

    const locked = await lock();
    const compiled = await compile();
    const inspected = await succeeds(() => inspectCommand('ops', { format: 'json' }));
    const resolved = await new Resolver({
      registryPath: join(project, 'registry'),
      localPath: join(project, '.promptscript'),
      registries: { '@x': 'https://git.example.com/org/x', '@z': `${ACCOUNT}org/z` },
      lockfile: await readLockfile(),
      cacheDir: join(project, 'home/.promptscript/cache'),
    }).resolve(join(project, '.promptscript/project.prs'));
    const written = await Promise.all(
      ['promptscript.lock', '.claude/skills/ops/SKILL.md'].map((path) => readFile(path, 'utf-8'))
    );

    expect(inspected).toContain('composedFrom');
    expect(written[1]).toContain('PHASE');
    expect(
      JSON.stringify([resolved.canonicalAst, resolved.provenance, resolved.errors.map(String)])
    ).not.toContain(SECRET);
    for (const text of [locked, compiled, inspected, ...written]) {
      expect(text).not.toContain(SECRET);
    }
  });

  it('is not in the error of an inline use which fails', async () => {
    await publishTo('x', { 'a.prs': prs('a', '') });
    await writeEntry(composing('@z/gone'));
    clearOutput();

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('gone');
    expect(printed()).not.toContain(SECRET);
  });
});
