import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rm, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import type { ValidateReportV1 } from '@promptscript/core';
import {
  clearOutput,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  printed,
  publish,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';
import { serveGit } from './git-http-backend.js';
import { validateCommand } from '../validate.js';

const TEMPLATE = `@meta { id: "t" syntax: "1.0.0" params: { name: string  strict?: boolean } }
@standards { code: ["{{name}}"] }
`;

describe('prs validate --format json: the code of an error from the resolver', () => {
  let served = '';
  let project = '';
  let server: Server;
  let host = '';

  beforeEach(async () => {
    served = await createRepository('prs-codes-');
    await publish(served, { 'base.prs': '@meta { id: "b" syntax: "1.0.0" }\n' }, 'v1.0.0');
    ({ server, host } = await listen(served, (request, response) => {
      if (request.url?.startsWith('/closed/')) {
        response.writeHead(401, { 'www-authenticate': 'Basic realm="git"' }).end();
        return;
      }
      serveGit(served, request, response);
    }));
    project = await enterProject('prs-codes-project-');
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  async function errorsOf(body: string): Promise<ValidateReportV1['errors']> {
    await writeEntry(body);
    clearOutput();
    await validateCommand({ format: 'json' });
    expect(process.exitCode).toBe(1);
    return (JSON.parse(printed()) as ValidateReportV1).errors;
  }

  /** The URL of a repository on the local server, or of a folder which is not there. */
  const urlOf = (repository: string): string =>
    repository === 'folder'
      ? pathToFileURL(join(served, 'none')).href
      : `http://${host}/${repository}`;

  /** The place of an import below the `@meta` line. */
  const placeIn = (file: string) => ({
    file: expect.stringMatching(new RegExp(`${file}$`)) as string,
    line: 2,
    column: 1,
  });

  it.each([
    ['a missing repository', 'none/repo', '@x/base', 'PS2004'],
    ['a folder which does not exist', 'folder', '@x/base', 'PS2004'],
    ['a repository which asks for a login', 'closed/repo', '@x/base', 'PS2005'],
    ['an unknown version', 'org/repo', '@x/base@9.9.9', 'PS2006'],
  ])('for %s', async (_case, repository, path, code) => {
    await configure(`  '@x': ${urlOf(repository)}`);

    for (const [body, message] of [
      [`@use ${path}`, 'Failed to resolve import: '],
      [`@inherit ${path}`, 'Failed to resolve parent: '],
    ] as const) {
      expect(await errorsOf(body)).toEqual([
        {
          code,
          cause: code,
          message: expect.stringContaining(message) as string,
          location: placeIn('project.prs'),
        },
      ]);
    }
  });

  it.each([
    ['a missing repository', 'none/repo', 'main', 'PS2004'],
    ['a folder which does not exist', 'folder', 'main', 'PS2004'],
    ['a repository which asks for a login', 'closed/repo', 'main', 'PS2005'],
    ['an unknown ref', 'org/repo', 'nope', 'PS2006'],
  ])('for %s in registry.git', async (_case, repository, ref, code) => {
    await writeConfig('registry:', '  git:', `    url: ${urlOf(repository)}`, `    ref: ${ref}`);

    expect(await errorsOf('@use @company/base')).toEqual([
      { code, cause: code, message: expect.stringContaining('Failed to clone registry') as string },
    ]);
  });

  it('for a folder which does not exist says nothing about a login', async () => {
    await configure(`  '@x': ${urlOf('folder')}`);

    const [error] = await errorsOf('@use @x/base');

    expect(error?.message).toContain('No Git repository at file:///');
    expect(error?.message).not.toContain('Authentication');
  });

  it.each([
    ['a missing parameter', '', 'PS2010'],
    ['an unknown parameter', '(name: "a", other: "b")', 'PS2011'],
    ['a parameter of the wrong type', '(name: "a", strict: "yes")', 'PS2012'],
  ])('for %s, with its place', async (_case, params, code) => {
    await writeConfig();
    await writeFile('.promptscript/template.prs', TEMPLATE);

    for (const keyword of ['@use', '@inherit']) {
      expect(await errorsOf(`${keyword} ./template${params}`)).toEqual([
        {
          code,
          cause: code,
          message: expect.any(String) as string,
          location: { ...placeIn('project.prs'), column: expect.any(Number) as number },
        },
      ]);
    }
  });

  it.each([
    ['in a text, with the place of the import', '["{{other}}"]', 'project.prs'],
    ['as a value, with its own place', '[{{other}}]', 'template.prs'],
  ])('for an undefined variable %s', async (_case, value, file) => {
    await writeConfig();
    await writeFile('.promptscript/template.prs', TEMPLATE.replace('["{{name}}"]', value));

    for (const keyword of ['@use', '@inherit']) {
      const [error] = await errorsOf(`${keyword} ./template(name: "a")`);

      expect(error).toMatchObject({ code: 'PS2013', cause: 'PS2013', location: { line: 2 } });
      expect(error?.location?.file).toMatch(new RegExp(`${file}$`));
    }
  });

  it('for a version behind a slash in an imported file', async () => {
    await configure(`  '@x': ${urlOf('org/repo')}`);
    await writeFile('.promptscript/a.prs', '@meta { id: "a" syntax: "1.0.0" }\n@use @x/a/@1.0.0\n');

    for (const keyword of ['@use', '@inherit']) {
      expect(await errorsOf(`${keyword} ./a`)).toEqual([
        {
          code: 'PS1003',
          cause: 'PS1003',
          message: expect.stringContaining('A version cannot follow "/"') as string,
          location: placeIn('a.prs'),
        },
      ]);
    }
  });

  it('for a missing file', async () => {
    await writeConfig();

    expect(await errorsOf('@use ./none')).toEqual([
      {
        code: 'PS2001',
        message: expect.stringContaining('File not found: ') as string,
        location: placeIn('project.prs'),
      },
    ]);
  });

  it('for a syntax error stays PS2000, with the code of the parser as cause', async () => {
    await writeConfig();

    const [error] = await errorsOf('@standards { code: [ }');

    expect(error?.code).toBe('PS2000');
    expect(error?.cause).toMatch(/^PS1\d{3}$/);
  });
});
