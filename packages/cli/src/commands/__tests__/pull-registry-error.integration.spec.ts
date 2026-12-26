import { rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { pullCommand } from '../pull.js';
import { clearOutput, enterProject, leaveProject, printed } from './lock-test-project.js';

describe('prs pull from a registry which', () => {
  let project: string;
  let server: Server;
  let status: number;
  let url: string;

  const configure = (...registry: string[]): Promise<void> =>
    writeFile(
      'promptscript.yaml',
      ['id: t', "syntax: '1.0.0'", "inherit: '@org/base'", 'targets: [claude]', 'registry:']
        .concat(registry.map((line) => `  ${line}`))
        .join('\n')
    );

  beforeEach(async () => {
    server = createServer((_request, response) => {
      response.statusCode = status;
      response.end();
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    project = await enterProject('prs-pull-error-');
    clearOutput();
  });

  afterEach(async () => {
    await leaveProject(project);
    await new Promise((resolve) => server.close(resolve));
  });

  it.each([
    [500, 'HTTP 500'],
    [403, 'HTTP 403'],
  ])('answers %i over HTTP', async (answer, expected) => {
    status = answer;
    await configure(`url: '${url}'`);

    await pullCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain(expected);
    expect(printed()).not.toContain('Not found in registry');
  });

  it('does not have the file', async () => {
    status = 404;
    await configure(`url: '${url}'`);

    await pullCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('Not found in registry: @org/base');
  });

  it('is a Git repository that cannot be cloned', async () => {
    status = 500;
    await configure('git:', `  url: '${url}/org/repo.git'`, 'cache:', '  enabled: false');

    try {
      await pullCommand({});
    } finally {
      await rm(join(project, 'home'), { recursive: true, force: true });
    }

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('Failed to clone');
    expect(printed()).not.toContain('Not found in registry');
  });
});
