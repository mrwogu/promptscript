import { readFile, rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { validateCommand } from '../validate.js';
import {
  clearOutput,
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  printed,
  publish,
  redirectToHost,
  succeeds,
  writeEntry,
} from './lock-test-project.js';

const context = (text: string): string =>
  `@meta { id: "base" syntax: "1.0.0" }\n@context { """${text}""" }\n`;

describe('compile and validate of a scoped path through an alias', () => {
  let served: string;
  let server: Server;
  let host: string;
  let project: string;

  beforeAll(async () => {
    served = await createRepository('prs-alias-repo-');
    await publish(served, { '@org/base.prs': context('TAGGED') }, 'v1.0.0');
    const git = gitIn(join(served, 'work'));
    git('checkout', '--quiet', '-b', 'feature/x');
    await writeFile(join(served, 'work/@org/base.prs'), context('BRANCH'));
    git('commit', '--quiet', '-am', 'branch');
    git('push', '--quiet', join(served, 'org/repo.git'), 'feature/x');
    git('checkout', '--quiet', 'main');
    await publish(served, { '@org/base.prs': context('LATEST') });
    ({ server, host } = await listen(served));
  });

  afterAll(async () => {
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await enterProject('prs-alias-project-');
    await redirectToHost(host, ['https://github.com/']);
    await configure("  '@company': https://github.com/org/repo");
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each([
    ['@company/@org/base', 'LATEST'],
    ['@company/@org/base@v1.0.0', 'TAGGED'],
    ['@company/@org/base@feature/x', 'BRANCH'],
    ['github.com/org/repo/@org/base@feature/x', 'BRANCH'],
  ])('should build %s', async (path, text) => {
    await writeEntry(`@use ${path}`);

    await succeeds(() => validateCommand({}));
    await compile();

    expect(await readFile('CLAUDE.md', 'utf-8')).toContain(text);
  });

  it.each(['@company/@1.0.0', 'github.com/org/repo/@1.0.0'])(
    'should refuse %s with a message about the version',
    async (path) => {
      await writeEntry(`@use ${path}`);
      clearOutput();

      await compileCommand({});

      expect(process.exitCode).toBe(1);
      expect(printed()).toContain('A version cannot follow "/"');
    }
  );
});
