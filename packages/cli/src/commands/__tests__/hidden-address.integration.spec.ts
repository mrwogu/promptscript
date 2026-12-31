import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import { basename } from 'node:path';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { resolveCommand } from '../resolve-cmd.js';
import {
  clearOutput,
  configure,
  enterProject,
  leaveProject,
  printed,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

// The Git cache takes the home folder when its module is loaded
const home = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const temporary = await mkdtemp(join(tmpdir(), 'prs-hidden-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

/** `Qq1`, `Zz2` and `Qq3` stand for parts of a password or a token. */
const forms = [
  'https://user:Qq1/Zz2@127.0.0.1:1/o/r',
  'user:Qq1/Zz2@127.0.0.1:1/o/r',
  'some.user:12/Zz2@127.0.0.1:1/o/r',
  'https://Qq1/Zz2@127.0.0.1:1/o/r',
  'Qq1/Zz2@127.0.0.1:1/o/r',
  'git://user:Qq1/Zz2@127.0.0.1:1/o/r',
  'https://user:Qq1@Qq3/Zz2@127.0.0.1:1/o/r',
  'https://user:Qq1@Qq3.x/Zz2@127.0.0.1:1/o/r',
  'https://Qq1.x/Zz2@127.0.0.1:1/o/r',
  'https://Qq1.x/Zz2@intranet/o/r',
  'https://user:Qq1#Zz2@127.0.0.1:1/o/r',
  'https://user:Qq1?Zz2@127.0.0.1:1/o/r',
];

describe.skipIf(process.platform === 'win32')('a part of a secret in an address', () => {
  let project: string;

  afterAll(async () => {
    for (const [name, value] of home.real) process.env[name] = value;
    await rm(home.temporary, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await enterProject('prs-hidden-');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each(forms)('is not printed for %s', async (url) => {
    const said: string[] = [];
    const run = async (command: () => Promise<unknown>): Promise<void> => {
      clearOutput();
      await command();
      said.push(printed());
    };

    await configure(`  '@x': '${url}'`);
    await writeEntry('@use @x/base');
    await run(() => compileCommand({}));
    await run(() => lockCommand({}));
    await run(() => resolveCommand('@x/base', {}));
    await run(() => resolveCommand(url, {}));
    await writeConfig('registry:', '  git:', `    url: '${url}'`, '    ref: v1.0.0');
    await writeEntry('');
    await run(() => compileCommand({}));
    await run(() => lockCommand({ dryRun: true }));
    await writeConfig(
      'registry:',
      '  git:',
      '    url: https://127.0.0.1:1/org/none',
      `    fallbackUrl: '${url}'`,
      '    ref: ^1.0.0'
    );
    await run(() => compileCommand({}));
    await run(() => lockCommand({}));

    // A random folder name can hold one of the marks
    const shown = [project, home.temporary].reduce(
      (text, folder) => text.replaceAll(basename(folder), ''),
      said.join('\n')
    );
    expect(shown).not.toMatch(/Qq1|Zz2|Qq3/i);
  });
});

describe('an error about a shortened address', () => {
  it('names the address without what was left out', async () => {
    const project = await enterProject('prs-named-');
    await configure("  '@x': 'https://Qq1.x/Zz2@intranet/o/r'");
    await writeEntry('@use @x/base');
    clearOutput();

    await lockCommand({});

    expect(printed()).toContain("at https://intranet/o/r (Git's message is left out");
    await leaveProject(project);
  });
});

describe('an import path with "@"', () => {
  it('is printed in full by prs resolve for a known host', async () => {
    const path = 'github.com/o/r/skills/a@b.md';
    const project = await enterProject('prs-shown-');
    await writeConfig('registries: {}');
    clearOutput();

    await resolveCommand(path, {});

    expect(printed()).toContain(path);
    await leaveProject(project);
  });
});
