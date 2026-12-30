import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { pullCommand } from '../commands/pull.js';

const TOKEN = 'dummy-t0ken';

describe('prs pull from an http registry with a token', () => {
  const originalCwd = process.cwd();
  const originalHome = process.env['HOME'];
  let project: string;
  let server: Server;
  let authorization: (string | undefined)[];
  let printed: string[];

  beforeEach(async () => {
    authorization = [];
    server = createServer((request, response) => {
      authorization.push(request.headers.authorization);
      response.end('@meta { id: "base" syntax: "1.0.0" }\n');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    project = await mkdtemp(join(tmpdir(), 'prs-pull-token-'));
    process.env['HOME'] = join(project, 'home');
    process.chdir(project);
    await mkdir('home');
    await writeFile(
      'promptscript.yaml',
      [
        'id: t',
        "syntax: '1.0.0'",
        "inherit: '@team/base'",
        'registry:',
        `  url: 'http://127.0.0.1:${(server.address() as AddressInfo).port}'`,
        '  auth:',
        '    type: bearer',
        `    token: ${TOKEN}`,
        'targets:',
        '  - claude',
        '',
      ].join('\n')
    );
    printed = [];
    const capture = (...values: unknown[]): void => {
      printed.push(values.map(String).join(' '));
    };
    vi.spyOn(console, 'log').mockImplementation(capture);
    vi.spyOn(console, 'warn').mockImplementation(capture);
    vi.spyOn(console, 'error').mockImplementation(capture);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    server.close();
    process.chdir(originalCwd);
    process.env['HOME'] = originalHome;
    process.exitCode = undefined;
    await rm(project, { recursive: true, force: true });
  });

  it('says on the console that the token is not sent, without printing it', async () => {
    await pullCommand({});

    const output = printed.join('\n');
    expect(process.exitCode ?? 0, output).toBe(0);
    expect(output).toContain('Registry token not sent');
    expect(output).toContain('only over https://');
    expect(output).not.toContain(TOKEN);
    expect(authorization).toEqual([undefined, undefined]);
    expect(await readFile('.promptscript/.inherited/team/base.prs', 'utf-8')).toContain('base');
  });

  describe('with a token in a variable and an https registry', () => {
    let host: string;
    let sent: [url: string, authorization: string | null][];

    beforeEach(async () => {
      const config = await readFile('promptscript.yaml', 'utf-8');
      await writeFile(
        'promptscript.yaml',
        config
          .replace('http://', 'https://')
          .replace(`token: ${TOKEN}`, 'tokenEnvVar: PULL_SPEC_TOKEN')
      );
      host = `https://127.0.0.1:${(server.address() as AddressInfo).port}`;
      vi.stubEnv('PULL_SPEC_TOKEN', TOKEN);
      sent = [];
      vi.stubGlobal('fetch', async (url: string | URL, init?: RequestInit) => {
        sent.push([new URL(url).origin, new Headers(init?.headers).get('authorization')]);
        return new Response('@meta { id: "base" syntax: "1.0.0" }\n');
      });
    });

    it('sends the token to a trusted host', async () => {
      vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', host);

      await pullCommand({});

      const output = printed.join('\n');
      expect(process.exitCode ?? 0, output).toBe(0);
      expect(sent).toContainEqual([host, `Bearer ${TOKEN}`]);
      expect(new Set(sent.map(([origin]) => origin))).toEqual(new Set([host]));
      expect(output).not.toContain(TOKEN);
    });

    it('sends nothing when only another host is trusted', async () => {
      vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', 'https://other.test');

      await pullCommand({});

      const output = printed.join('\n');
      expect(process.exitCode).toBe(1);
      expect(sent).toEqual([]);
      expect(output).toContain('PULL_SPEC_TOKEN');
      expect(output).toContain('not a trusted registry host');
      expect(output).not.toContain(TOKEN);
    });

    it('names the variable of a token which cannot be sent, without printing it', async () => {
      vi.stubEnv('PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS', host);
      vi.stubEnv('PULL_SPEC_TOKEN', 'SECRET1\nSECRET2');

      await pullCommand({});

      const output = printed.join('\n');
      expect(process.exitCode).toBe(1);
      expect(output).toContain('The registry token in PULL_SPEC_TOKEN holds a line break');
      expect(output).not.toContain('SECRET');
      expect(sent).toEqual([]);
    });
  });
});
