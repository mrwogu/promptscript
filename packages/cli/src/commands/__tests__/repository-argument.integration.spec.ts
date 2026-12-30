import { rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { stringify as stringifyYaml } from 'yaml';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import { resolveCommand } from '../resolve-cmd.js';
import { vendorSyncCommand } from '../vendor.js';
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
  const temporary = await mkdtemp(join(tmpdir(), 'prs-argument-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

/** Git reads these as an option or as a helper program, not as an address. */
const forms = ['-utouch:x', '--exec=touch:x', '--config=core.sshCommand=touch;a:b', 'zz::x'];

describe.skipIf(process.platform === 'win32')('the repository argument of Git', () => {
  let project: string;

  afterAll(async () => {
    for (const [name, value] of home.real) process.env[name] = value;
    await rm(home.temporary, { recursive: true, force: true });
  });

  beforeEach(async () => {
    project = await enterProject('prs-argument-');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  it.each(forms)('refuses %s for every command', async (value) => {
    const expectRefused = async (command: () => Promise<unknown>): Promise<void> => {
      clearOutput();
      process.exitCode = 0;
      await command();
      expect(printed()).toContain('Invalid Git repository URL');
    };

    await configure(`  '@x': '${value}'`);
    await writeEntry('@use @x/base@^1.0.0');
    await expectRefused(() => compileCommand({}));
    await expectRefused(() => lockCommand({}));
    await expectRefused(() => resolveCommand('@x/base', {}));
    await writeConfig('registry:', '  git:', `    url: '${value}'`, '    ref: ^1.0.0');
    await writeEntry('');
    await expectRefused(() => compileCommand({}));
    await expectRefused(() => lockCommand({}));
    await writeConfig(
      'registry:',
      '  git:',
      '    url: https://127.0.0.1:1/o/none',
      `    fallbackUrl: '${value}'`
    );
    await expectRefused(() => lockCommand({}));
    await writeConfig('registries: {}');
    await writeFile(
      join(project, 'promptscript.lock'),
      stringifyYaml({
        version: 1,
        dependencies: {
          [value]: { version: 'latest', commit: 'a'.repeat(40), integrity: 'sha256-pending' },
        },
      })
    );
    await expectRefused(() => vendorSyncCommand({}));
    expect(existsSync(join(project, 'x'))).toBe(false);

    await writeFile(
      join(project, 'promptscript.lock'),
      stringifyYaml({
        version: 1,
        dependencies: {
          'https://git.invalid/o/r': {
            version: 'latest',
            commit: 'a'.repeat(40),
            integrity: 'sha256-pending',
            gitUrl: value,
          },
        },
      })
    );
    await writeEntry('@use git.invalid/o/r/base');
    await expectRefused(() => compileCommand({}));
    await expectRefused(() => vendorSyncCommand({}));
  });
});
