import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readMachineConfig } from './machine-config.js';

describe('what a project needs from the computer', () => {
  let home: string;
  let system: string;

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'prs-machine-'));
    system = join(home, 'system.yaml');
  });

  afterEach(() => {
    rmSync(home, { recursive: true, force: true });
  });

  it('should be the cache of prs and nothing else on a plain computer', () => {
    expect(readMachineConfig({}, home, system)).toEqual({
      cacheDir: join(home, '.promptscript/cache'),
      replacesConfig: false,
      addsRegistries: false,
    });
    expect(readMachineConfig({}).cacheDir).toBe(join(homedir(), '.promptscript/cache'));
  });

  it.each(['PROMPTSCRIPT_REGISTRY_GIT_URL', 'PROMPTSCRIPT_REGISTRY_URL'])(
    'should know that %s can add a registry',
    (name) => {
      expect(readMachineConfig({ [name]: 'x' }, home, system).addsRegistries).toBe(true);
    }
  );

  it('should know that a variable names another config', () => {
    const { replacesConfig } = readMachineConfig({ PROMPTSCRIPT_CONFIG: 'x' }, home, system);

    expect(replacesConfig).toBe(true);
  });

  it.each(['.promptscript/config.yaml', 'system.yaml'])('should see the config %s', (name) => {
    mkdirSync(join(home, '.promptscript'));
    writeFileSync(join(home, name), '');

    expect(readMachineConfig({}, home, system).addsRegistries).toBe(true);
  });
});
