import { open, stat } from 'node:fs/promises';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { projectPlaceOf } from './project-place.js';
import { readProjectSettings, type ProjectSettings } from './project-settings.js';

const LOCK = 'version: 1\ndependencies: {}\n';

describe('the settings of a project', () => {
  let base: string;
  let root: string;

  beforeEach(() => {
    base = realpathSync.native(mkdtempSync(join(tmpdir(), 'prs-settings-')));
    root = join(base, 'work');
    mkdirSync(root);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(base, { recursive: true, force: true });
  });

  function read(config: string, lockfile?: string): Promise<ProjectSettings> {
    writeFileSync(join(root, 'promptscript.yaml'), config);
    if (lockfile !== undefined) writeFileSync(join(root, 'promptscript.lock'), lockfile);
    return readProjectSettings(projectPlaceOf(join(root, 'x.prs'), [root])!);
  }

  const entriesOf = async (config: string): Promise<string[]> =>
    (await read(config)).entries.map((entry) => entry.slice(root.length + 1).replaceAll('\\', '/'));

  it('should have the defaults of prs', async () => {
    expect(await read('id: a\n')).toEqual({
      entries: [join(root, '.promptscript/project.prs')],
      registryPath: join(root, 'registry'),
      registries: {},
      skillTargets: {},
      universalDir: '.agents',
      lockfile: undefined,
      isComplete: true,
    });
  });

  it('should read what the resolver needs', async () => {
    const settings = await read(
      `registry: { path: ./shared }
registries: { '@acme': https://github.com/acme/standards }
skillTargets: { './a.md': docs }
universalDir: false
`,
      LOCK
    );

    expect(settings).toMatchObject({
      registryPath: join(root, 'shared'),
      registries: { '@acme': 'https://github.com/acme/standards' },
      skillTargets: { './a.md': 'docs' },
      universalDir: false,
      lockfile: { version: 1 },
      isComplete: true,
    });
  });

  it.each([
    ['input: { entry: main.prs }', ['main.prs']],
    ['input: { entry: main.prs }\nbuilds: { a: { entry: a.prs } }', ['a.prs']],
    ['targets: [claude]\nbuilds: { a: { entry: a.prs } }', ['.promptscript/project.prs', 'a.prs']],
    ['builds: { a: { entry: a.prs }, b: {} }', ['a.prs', '.promptscript/project.prs']],
    ['builds: { a: { entry: a.prs }, b: { entry: b.prs, enabled: false } }', ['a.prs']],
    ['builds: { a: { entry: a.prs }, b: { entry: a.prs } }', ['a.prs']],
    ['input: { entry: "" }', ['.promptscript/project.prs']],
    ['input: { entry: }', ['.promptscript/project.prs']],
    ['input: { entry: main.prs }\nbuilds: { a: { entry: "" } }', ['.promptscript/project.prs']],
    ['input: { entry: value-of-a-variable.prs }', ['value-of-a-variable.prs']],
  ])('should have the entries of: %s', async (config, entries) => {
    expect(await entriesOf(config)).toEqual(entries);
  });

  it('should not have an entry out of the workspace', async () => {
    expect(await entriesOf('builds: { a: { entry: ../a.prs }, b: { entry: b.prs } }')).toEqual([
      'b.prs',
    ]);
  });

  it.each([
    ['a base config', 'extends: ./base.yaml'],
    ['a Git registry', 'registry: { git: { url: https://github.com/a/b }, path: ./x }'],
    ['an HTTP registry', 'registry: { url: https://example.com }'],
    ['a registry out of the workspace', 'registry: { path: ../shared }'],
    ['an entry out of the workspace', 'builds: { a: { entry: ../a.prs }, b: { entry: b.prs } }'],
    ['an entry which is no text', 'builds: { a: { entry: 5 }, b: { entry: b.prs } }'],
    ['a build which is no mapping', 'builds: { a: main.prs, b: { entry: b.prs } }'],
    ['builds which are no mapping', 'builds: [main.prs]'],
  ])('should not be complete with %s', async (_name, config) => {
    expect((await read(config)).isComplete).toBe(false);
  });

  it.each([
    ['a Git registry', 'registry: { git: { url: https://github.com/a/b }, path: ./registry }'],
    ['a registry path with a variable', 'registry: { path: "${WHERE}" }'],
  ])('should not take the local registry folder for %s', async (_name, config) => {
    mkdirSync(join(root, 'registry'));

    const { registryPath, isComplete } = await read(config);

    expect(registryPath).toContain('no-registry-');
    expect(isComplete).toBe(false);
  });

  it('should take the local folder of an HTTP registry, as prs does', async () => {
    const { registryPath } = await read('registry: { url: https://example.com }');

    expect(registryPath).toBe(join(root, 'registry'));
  });

  it('should never have a value of the environment', async () => {
    vi.stubEnv('PRS_SPEC_VALUE', 'secret');

    const settings = await read(`input: { entry: '\${PRS_SPEC_VALUE}/a.prs' }
registries: { '@a': 'https://\${PRS_SPEC_VALUE}@x.com/a', '@b': https://x.com/b }
universalDir: '\${PRS_SPEC_VALUE}'
`);

    expect(settings.isComplete).toBe(false);
    expect(settings.entries).toEqual([]);
    expect(settings.registries).toEqual({ '@b': 'https://x.com/b' });
    expect(JSON.stringify(settings)).not.toMatch(/secret|PRS_SPEC_VALUE/);
  });

  it.each([
    ['a config with a YAML error', 'token: [secret\n', undefined, 'The config is no valid YAML.'],
    ['an empty config', '', undefined, 'The config is empty or no YAML mapping.'],
    ['a lockfile with a YAML error', 'id: a', 'x: [secret\n', 'The lockfile is no valid YAML.'],
    ['a wrong lockfile', 'id: a', 'x: secret\n', 'The lockfile is not valid.'],
  ])('should not quote the file in an error: %s', async (_name, config, lockfile, message) => {
    await expect(read(config, lockfile)).rejects.toThrow(new Error(message));
  });

  it('should refuse a config which is too large', async () => {
    await expect(read('#'.repeat(1024 * 1024 + 1))).rejects.toThrow('at most 1 MB');
    expect((await read('id: a\n'.padEnd(1024 * 1024, '#'))).isComplete).toBe(true);
  });

  it('should refuse a lockfile which is a folder', async () => {
    mkdirSync(join(root, 'promptscript.lock'));

    await expect(read('id: a')).rejects.toThrow('regular files');
  });

  it('should refuse a config which grows over the limit after the look at its size', async () => {
    writeFileSync(join(root, 'small'), '');
    const handle = await open(join(root, 'small'));
    const look = vi.spyOn(Object.getPrototypeOf(handle) as typeof handle, 'stat');
    await handle.close();
    look.mockResolvedValue(await stat(join(root, 'small')));

    const result = read('#'.repeat(1024 * 1024 + 1)).finally(() => look.mockRestore());

    await expect(result).rejects.toThrow('at most 1 MB');
  });

  it.skipIf(process.platform === 'win32')(
    'should not read a lockfile which is a link out of the workspace',
    async () => {
      writeFileSync(join(base, 'other.lock'), LOCK);
      symlinkSync(join(base, 'other.lock'), join(root, 'promptscript.lock'));

      expect((await read('id: a')).lockfile).toBeUndefined();
    }
  );

  it('should read a list with a variable, which YAML does not accept', async () => {
    const settings = await read('targets: [claude, ${EXTRA:-a}]\nregistry: { path: "${WHERE}" }\n');

    expect(settings).toMatchObject({
      entries: [join(root, '.promptscript/project.prs')],
      isComplete: false,
    });
  });

  it('should not take a registry folder which leads out of the workspace', async () => {
    mkdirSync(join(base, 'other'));
    symlinkSync(join(base, 'other'), join(root, 'linked'), 'junction');

    for (const path of ['./linked', './linked/missing']) {
      const settings = await read(`registry: { path: ${path} }\n`);

      expect(settings.registryPath).toContain('no-registry-');
      expect(settings.isComplete).toBe(false);
    }
  });

  it('should take a linked registry folder of the workspace', async () => {
    mkdirSync(join(root, 'real'));
    symlinkSync(join(root, 'real'), join(root, 'linked'), 'junction');

    expect(await read('registry: { path: ./linked }\n')).toMatchObject({
      registryPath: join(root, 'real'),
      isComplete: true,
    });
  });
});
