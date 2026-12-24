import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { vendorCheckCommand, vendorSyncCommand } from '../vendor.js';
import {
  commitWork,
  compile,
  configure,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

describe.skipIf(process.platform === 'win32')('vendored repositories with nested paths', () => {
  let served: string;
  let server: Server;
  let host: string;
  let project: string;

  beforeAll(async () => {
    served = await mkdtemp(join(tmpdir(), 'prs-vendor-served-'));
    const git = gitIn(served);
    git('init', '--quiet', '--initial-branch=main', 'work');
    await mkdir(join(served, 'work', 'std'));
    await writeFile(
      join(served, 'work', 'std', 'sec.prs'),
      '@meta { id: "sec" syntax: "1.0.0" }\n@standards { security: ["Use TLS"] }\n'
    );
    commitWork(served, 'a', '1.0.0');
    // The second repository lies below the path of the first one.
    git('clone', '--quiet', '--bare', 'work', 'org/repo');
    git('clone', '--quiet', '--bare', 'work', 'org/repo/sub');
    ({ server, host } = await listen(served));
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await enterProject('prs-vendor-project-');
    await configure(
      `  '@outer': 'http://${host}/org/repo'`,
      `  '@inner': 'http://${host}/org/repo/sub'`
    );
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each([
    ['outer', 'inner'],
    ['inner', 'outer'],
  ])('keeps both repositories when %s comes first', async (first, second) => {
    await writeEntry(`@use @${first}/std/sec as one\n@use @${second}/std/sec as two`);
    await lock();

    await succeeds(() => vendorSyncCommand({}));

    await succeeds(() => vendorCheckCommand({}));
    const manifest = await readFile('.promptscript/vendor/.vendor-manifest.json', 'utf-8');
    expect(manifest).toContain(`"path": "${host.replace(':', '_')}/org/repo"`);
    expect(manifest).toMatch(/"path": "_nested\/[0-9a-f]{16}"/);
    await rm(join(project, 'home'), { recursive: true, force: true });
    await compile();
    expect(await readFile('CLAUDE.md', 'utf-8')).toContain('Use TLS');
  });
});
