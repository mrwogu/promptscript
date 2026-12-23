import { readFile, rm, writeFile } from 'node:fs/promises';
import { type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { stringify as stringifyYaml } from 'yaml';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { resolveCommand } from '../resolve-cmd.js';
import { skillsAddCommand, skillsUpdateCommand } from '../skills.js';
import {
  createRepository,
  publish,
  listen,
  enterProject,
  leaveProject,
  redirectToHost,
  configure,
  writeEntry,
  printed,
  clearOutput,
  succeeds,
  lock,
  compile,
  readLockfile,
} from './lock-test-project.js';

const SKILL = 'git.test/org/repo/sk/demo/SKILL.md';

describe.skipIf(process.platform === 'win32')('two pins of one repository', () => {
  let served: string;
  let server: Server;
  let project: string;

  const versions = async (): Promise<string[]> =>
    Object.values((await readLockfile()).dependencies)
      .map((dependency) => dependency.version)
      .sort((a, b) => a.localeCompare(b));
  const compiled = (): Promise<string> => readFile('CLAUDE.md', 'utf-8');

  beforeEach(async () => {
    served = await createRepository('prs-two-pins-served-');
    await publish(
      served,
      {
        'co/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { a: ["one"] }\n',
        'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nBody\n',
        'skills/a.prs':
          '@meta { id: "a" syntax: "1.0.0" }\n' +
          '@skills { a: { description: "d" content: "c" references: ["references/r.md"] } }\n',
        'skills/references/r.md': 'one\n',
      },
      '1.0.0'
    );
    await publish(
      served,
      {
        'co/base.prs': '@meta { id: "base" syntax: "1.0.0" }\n@standards { b: ["two"] }\n',
        'sk/demo/SKILL.md': '---\nname: demo\ndescription: d\n---\nSecond body\n',
      },
      '2.0.0'
    );
    const listening = await listen(served);
    server = listening.server;
    project = await enterProject('prs-two-pins-project-');
    await redirectToHost(listening.host, [
      'https://git.test/',
      'https://bot:PW1@git.test/',
      'ssh://git@git.test/',
      'git@git.test:',
    ]);
  });

  afterEach(async () => {
    await leaveProject(project);
    server.close();
    await rm(served, { recursive: true, force: true });
  });

  const PAIRS: [string, string][] = [
    ['https://git.test/org/repo', 'ssh://git@git.test/org/repo'],
    ['ssh://git@git.test/org/repo', 'https://git.test/org/repo'],
    ['https://bot:PW1@git.test/org/repo', 'git@git.test:org/repo'],
    ['git@git.test:org/repo', 'https://bot:PW1@git.test/org/repo'],
    ['https://git.test/org/repo', 'https://git.test/org/repo.git'],
    ['https://git.test/org/repo.git', 'https://git.test/org/repo'],
  ];

  it.each(PAIRS)('compiles each import from its own pin: %s and %s', async (a, b) => {
    await configure(`  '@a': '${a}'`, `  '@b': '${b}'`);
    await writeEntry('@use @a/co/base@1.0.0 as one\n@use @b/co/base@2.0.0 as two');
    await lock();
    expect(await versions()).toEqual(['1.0.0', '2.0.0']);

    await compile();

    const output = await compiled();
    expect(output).toContain('one');
    expect(output).toContain('two');
    const resolved = await succeeds(() => resolveCommand('@b/co/base@2.0.0', {}));
    expect(resolved).toContain('2.0.0');
    expect(resolved).not.toContain('1.0.0');
  });

  it('compiles an added skill from the pin of the skill, not of an SSH import', async () => {
    await configure("  '@a': 'ssh://git@git.test/org/repo'");
    await writeEntry('');
    await succeeds(() => skillsAddCommand(SKILL, {}));
    const added = await readLockfile();
    await rm('promptscript.lock');
    await writeEntry('@use @a/co/base@1.0.0 as one');
    await lock();
    const imported = await readLockfile();
    // The lockfile as two commands of an older release left it
    await writeFile(
      'promptscript.lock',
      stringifyYaml({
        ...added,
        dependencies: { ...imported.dependencies, ...added.dependencies },
      })
    );
    await writeEntry(`@use @a/co/base@1.0.0 as one\n@use ${SKILL.replace('/SKILL.md', '')}`);

    await compile();

    expect(await readFile('.claude/skills/demo/SKILL.md', 'utf-8')).toContain('Second body');
  });

  const SSH = 'ssh://git@git.test/org/repo';
  const SCP = 'git@git.test:org/repo';
  const HTTPS = 'https://git.test/org/repo.git';
  const IMPORTS = '@use @a/co/base@1.0.0 as one\n@use @b/co/base@2.0.0 as two';

  /** A lockfile with an SSH and an scp entry of one repository, at different pins. */
  const twoPins = async (): Promise<void> => {
    await configure(`  '@a': '${SSH}'`, `  '@b': '${SCP}'`);
    await writeEntry(IMPORTS);
    await lock();
  };
  const oneHttpsAlias = async (): Promise<void> => {
    await configure(`  '@c': '${HTTPS}'`);
    await writeEntry('@use @c/co/base@1.0.0');
  };

  it.each([
    ['lock', {}],
    ['update', { update: true }],
  ])('pins a third way to write the URL again with prs %s', async (_name, options) => {
    await twoPins();
    await oneHttpsAlias();

    const printed = await succeeds(() => lockCommand(options));

    expect(printed).toContain('different pins');
    expect(await versions()).toEqual(['1.0.0']);
    await compile();
  });

  it('adds and updates a skill beside two pins of other ways to write the URL', async () => {
    await twoPins();

    await succeeds(() => skillsAddCommand(SKILL, {}));
    await compile();
    await succeeds(() => skillsUpdateCommand(undefined, {}));

    await compile();
    expect((await readLockfile()).dependencies).toHaveProperty([SSH]);
    expect((await readLockfile()).dependencies).toHaveProperty([SCP]);
  });

  /** The command that the message of a failed one names, run, and the failed one again. */
  const repairsAsSaid = async (): Promise<void> => {
    clearOutput();
    await compileCommand({ force: true });
    expect(process.exitCode).toBe(1);
    const named = /[`"]prs (lock|skills update)[`"]/.exec(printed())?.[1];
    expect(named, printed()).toBeDefined();

    await succeeds(() => (named === 'lock' ? lockCommand({}) : skillsUpdateCommand(undefined, {})));

    await compile();
  };

  it('repairs what it says when a reader finds two pins', async () => {
    await twoPins();
    await oneHttpsAlias();

    await repairsAsSaid();
  });

  it('repairs what it says when both pins hold skills', async () => {
    await twoPins();
    const written = await readLockfile();
    for (const dependency of Object.values(written.dependencies)) {
      Object.assign(dependency, { source: 'md', skills: [SKILL] });
    }
    await writeFile('promptscript.lock', stringifyYaml(written));
    await oneHttpsAlias();

    await repairsAsSaid();
  });

  it('repairs what it says for two entries that differ in credentials only', async () => {
    await configure("  '@a': 'https://git.test/org/repo'");
    await writeEntry('@use @a/co/base@1.0.0 as one');
    await lock();
    const written = await readLockfile();
    const [entry] = Object.values(written.dependencies);
    written.dependencies['https://bot:PW1@git.test/org/repo'] = {
      ...entry!,
      version: '2.0.0',
      commit: '2'.repeat(40),
    };
    await writeFile('promptscript.lock', stringifyYaml(written));

    await repairsAsSaid();
  });
});
