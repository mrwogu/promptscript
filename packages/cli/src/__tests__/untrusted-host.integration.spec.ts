import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lockCommand } from '../commands/lock.js';
import { pullCommand } from '../commands/pull.js';
import { skillsAddCommand, skillsUpdateCommand } from '../commands/skills.js';
import { validateCommand } from '../commands/validate.js';
import { vendorSyncCommand } from '../commands/vendor.js';

const SECRET = 'dummy-s3cret';

describe('a project that sends a variable to a host nobody trusts', () => {
  const originalCwd = process.cwd();
  let project: string;
  let server: Server;
  let requests: string[];
  let host: string;
  let printed: string[];

  beforeEach(async () => {
    requests = [];
    server = createServer((request, response) => {
      requests.push(String(request.url));
      response.statusCode = 404;
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    project = await mkdtemp(join(tmpdir(), 'prs-untrusted-host-'));
    vi.stubEnv('HOME', join(project, 'home'));
    vi.stubEnv('MY_SECRET', SECRET);
    vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', '');
    process.chdir(project);
    await mkdir('.promptscript');
    await writeFile(
      'promptscript.lock',
      [
        'version: 1',
        'dependencies:',
        '  https://git.test/o/r:',
        '    version: v1.0.0',
        `    commit: ${'a'.repeat(40)}`,
        '    integrity: sha256-pending',
        '  git.test/o/r/skills/one:',
        '    version: v1.0.0',
        `    commit: ${'a'.repeat(40)}`,
        '    integrity: sha256-pending',
        '    source: md',
        '',
      ].join('\n')
    );
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.0.0" }\n@inherit @team/base\n'
    );
    host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    printed = [];
  });

  async function writeConfig(url: string): Promise<void> {
    await writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        "inherit: '@team/base'",
        'registry:',
        '  git:',
        `    url: '${url}'`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
  }

  beforeEach(() => {
    const capture = (...values: unknown[]): void => {
      printed.push(values.map(String).join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
    vi.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    server.close();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(project, { recursive: true, force: true });
  });

  it.each([
    ['pull', () => pullCommand({})],
    ['vendor sync', () => vendorSyncCommand({})],
    ['lock', () => lockCommand({})],
    ['validate', () => validateCommand({})],
    ['skills add', () => skillsAddCommand('git.test/o/r/skills/other', {})],
    ['skills update', () => skillsUpdateCommand(undefined, {})],
  ])('stops prs %s before any request', async (_name, run) => {
    // The second one looks like SSH to github.com, but becomes a URL of the local server
    for (const url of [`http://${host}/\${MY_SECRET}/r`, `github.com:x@${host}/\${MY_SECRET}/r`]) {
      printed = [];
      await writeConfig(url);
      await run().catch((error: unknown) => printed.push(String(error)));

      const output = printed.join('\n');
      expect(requests).toEqual([]);
      expect(output).toContain('not a trusted registry host');
      expect(output).not.toContain(SECRET);
    }
  });
});
