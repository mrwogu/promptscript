import { existsSync } from 'node:fs';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryCache } from '@promptscript/resolver';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  listen,
  lock,
  publish,
} from './lock-test-project.js';

const OUTPUT = '.claude/skills/r/extra.txt';

describe.skipIf(process.platform === 'win32')('the files of a cached repository', () => {
  let served: string;
  let server: Server;
  let project: string;
  let checkout: string;

  beforeEach(async () => {
    served = await createRepository('prs-cached-files-served-');
    await publish(
      served,
      {
        'skills/r/SKILL.md': '---\nname: r\ndescription: R\n---\n\nBody\n',
        'skills/r/extra.txt': 'extra\n',
        'other/deep/file.txt': 'not imported\n',
      },
      '1.0.0'
    );
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-cached-files-project-');
    const url = `http://${listening.host}/org/repo.git`;
    await configure(`  '@x': '${url}'`);
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.7.0" }\n@use @x/skills/r@1.0.0\n'
    );
    await lock();
    await compile();
    const cache = new RegistryCache(join(project, 'home/.promptscript/cache'));
    checkout = cache.getCachePath(url, '1.0.0');
    expect(existsSync(join(checkout, 'skills/r/extra.txt'))).toBe(true);
    await rm('.claude', { recursive: true });
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  it('should come back when one is missing', async () => {
    await rm(join(checkout, 'skills/r/extra.txt'));

    await compile();

    expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
  });

  it('should not be cloned again for a folder which nothing imports', async () => {
    expect(existsSync(join(checkout, 'other/deep/file.txt'))).toBe(false);
    server.close();

    await compile();

    expect(await readFile(OUTPUT, 'utf-8')).toBe('extra\n');
  });
});
