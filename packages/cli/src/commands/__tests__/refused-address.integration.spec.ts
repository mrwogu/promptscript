import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compileCommand } from '../compile.js';
import { lockCommand } from '../lock.js';
import {
  clearOutput,
  configure,
  enterProject,
  leaveProject,
  printed,
  writeConfig,
  writeEntry,
} from './lock-test-project.js';

/** The `/` of the password is not encoded, so the URL has another meaning. */
const url = 'https://someone:pwsecret/more@127.0.0.1:1/org/repo';

describe('an address with "/" in its user part', () => {
  let project: string;

  beforeEach(async () => {
    project = await enterProject('prs-refused-');
  });

  afterEach(async () => {
    await leaveProject(project);
  });

  const configs = {
    'an alias which is imported': async () => {
      await configure(`  '@x': ${url}`);
      await writeEntry('@use @x/base');
    },
    'an alias which is not imported': async () => {
      await configure(`  '@x': ${url}`);
      await writeEntry('');
    },
    'the default registry': async () => {
      await writeConfig('registry:', '  git:', `    url: ${url}`);
      await writeEntry('');
    },
  };

  it.each(Object.entries(configs))('should be shown without it for %s', async (_name, setUp) => {
    await setUp();

    for (const command of [() => lockCommand({}), () => compileCommand({})]) {
      clearOutput();
      await command();

      expect(printed()).not.toContain('pwsecret');
      expect(printed()).not.toContain('someone');
    }
  });

  it('should fail prs lock with the address it refused', async () => {
    await configs['an alias which is not imported']();
    clearOutput();

    await lockCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('Invalid Git repository URL: https://127.0.0.1:1/org/repo.');
  });
});
