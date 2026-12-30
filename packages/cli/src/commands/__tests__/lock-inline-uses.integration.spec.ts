import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  gitIn,
  leaveProject,
  listen,
  lock,
  publish,
  readLockfile,
  redirectToHost,
  writeConfig,
} from './lock-test-project.js';

const META = '@meta { id: "t" syntax: "1.7.0" }\n';
const OPS = '@skills { ops: { description: "o" content: "O" } }\n';
const triage = (text: string): Record<string, string> => ({
  'co/base.prs': `${META}@skills { triage: { description: "t" content: "${text}" } }\n`,
});

/** The statements which put the local phase `./triage` into the skill `ops`. */
const PLACES: [string, string][] = [
  ['@skills', '@skills {\n  ops: { description: "o" content: "O" }\n  @use ./triage\n}\n'],
  ['@extend skills', `${OPS}@extend skills {\n  @use ./triage\n}\n`],
  ['@extend skills.ops', `${OPS}@extend skills.ops {\n  @use ./triage\n}\n`],
  [
    '@override skills',
    `${OPS}@override skills {\n  ops: { description: "o" content: "O" }\n  @use ./triage\n}\n`,
  ],
];

describe.skipIf(process.platform === 'win32')('prs lock with an inline @use', () => {
  let served: string;
  let server: Server;
  let project: string;

  beforeEach(async () => {
    served = await createRepository('prs-inline-served-');
    await publish(served, triage('first'), '1.0.0');
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-inline-project-');
    await redirectToHost(listening.host, ['https://git.test/']);
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  /** Lock, change the repository, and compile without the cache. */
  async function lockAndCompile(statements: string, imported: string): Promise<string> {
    await writeFile('.promptscript/project.prs', META + statements);
    await writeFile(
      '.promptscript/triage.prs',
      `${META}@use ${imported}\n@skills { triage: {} }\n`
    );
    await lock();
    const commit = await publish(served, triage('second'));
    gitIn(join(served, 'org/repo.git'))('tag', '--force', '1.0.0', commit);
    for (const entry of await readdir('home')) {
      if (entry !== '.gitconfig') await rm(`home/${entry}`, { recursive: true });
    }
    await compile();
    return readFile('.claude/skills/ops/SKILL.md', 'utf-8');
  }

  it.each(PLACES)('locks a URL import of a phase in %s', async (_place, statements) => {
    await writeConfig();

    const skill = await lockAndCompile(statements, 'git.test/org/repo/co/base');

    expect(skill).toContain('first');
    const { dependencies } = await readLockfile();
    expect(dependencies['https://git.test/org/repo']?.version).toBe('latest');
  });

  it.each(PLACES)('locks the version of an import of a phase in %s', async (_place, statements) => {
    await configure("  '@reg': 'https://git.test/org/repo'");

    const skill = await lockAndCompile(statements, '@reg/co/base@1.0.0');

    expect(skill).toContain('first');
    const { dependencies } = await readLockfile();
    expect(dependencies['https://git.test/org/repo']?.version).toBe('1.0.0');
  });
});
