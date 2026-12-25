import { appendFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stringify as stringifyYaml } from 'yaml';
import { vendorCheckCommand, vendorSyncCommand } from '../vendor.js';
import {
  compile,
  configure,
  createRepository,
  enterProject,
  leaveProject,
  lock,
  publish,
  readLockfile,
  succeeds,
  clearOutput,
  printed,
  writeEntry,
} from './lock-test-project.js';

// The Git cache takes the home folder when its module is loaded
const home = await vi.hoisted(async () => {
  const { mkdtemp } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const temporary = await mkdtemp(join(tmpdir(), 'prs-key-home-'));
  const real = ['HOME', 'USERPROFILE'].map((name) => [name, process.env[name]] as const);
  for (const [name] of real) process.env[name] = temporary;
  return { real, temporary };
});

const first = 'git@one.test:a@b.com/x';
const second = 'git@two.test:c@b.com/x';
const manifest = '.promptscript/vendor/.vendor-manifest.json';

describe.skipIf(process.platform === 'win32')('the lockfile key of git@host:path', () => {
  let served: string;
  let project: string;

  afterAll(async () => {
    for (const [name, value] of home.real) process.env[name] = value;
    await rm(home.temporary, { recursive: true, force: true });
  });

  beforeEach(async () => {
    served = await createRepository('prs-key-served-');
    await publish(served, { 'base.prs': '@meta { id: "base" syntax: "1.0.0" }\n' }, 'v1.0.0');
    project = await enterProject('prs-key-project-');
    await mkdir('home', { recursive: true });
    for (const url of [first, `${first}/y`, second]) {
      await appendFile(
        'home/.gitconfig',
        `[url "file://${served}/org/repo"]\n\tinsteadOf = ${url}\n`
      );
    }
  });

  afterEach(async () => {
    await leaveProject(project);
    await rm(served, { recursive: true, force: true });
  });

  /** Write the lockfile as before: the key is what stands behind the last "@". */
  const shortenKey = async (url = first): Promise<string> => {
    const stored = await readLockfile();
    const entry = stored.dependencies[url]!;
    stored.dependencies = { [url.slice(url.lastIndexOf('@') + 1)]: entry };
    await writeFile('promptscript.lock', stringifyYaml(stored));
    return entry.commit;
  };

  it('keeps two repositories with the same end apart', async () => {
    await configure(`  '@x': ${first}`, `  '@y': ${second}`);
    await writeEntry('@use @x/base\n@use @y/base as y');

    await lock();

    const keys = Object.keys((await readLockfile()).dependencies);

    keys.sort((a, b) => a.localeCompare(b));
    expect(keys).toEqual([first, second]);
    await compile();
  });

  it('reads a short key without locking again', async () => {
    await configure(`  '@x': ${first}`);
    await writeEntry('@use @x/base');
    await lock();
    const commit = await shortenKey();
    await publish(served, { 'other.prs': '@meta { id: "other" syntax: "1.0.0" }\n' });

    await compile();
    await lock();

    expect((await readLockfile()).dependencies[first]?.commit).toBe(commit);
  });

  it('reads a vendor manifest with a short key', async () => {
    await configure(`  '@x': ${first}`);
    await writeEntry('@use @x/base');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    const stored = await readFile(manifest, 'utf-8');
    expect(stored).toContain(`"${first}"`);
    await writeFile(manifest, stored.replace(`"${first}"`, '"b.com/x"'));
    await shortenKey();

    await compile();
  });

  it.each([first, `${first}/y`])(
    'checks the vendor directory with a short key of %s',
    async (url) => {
      await configure(`  '@x': ${url}`);
      await writeEntry('@use @x/base');
      await lock();
      await succeeds(() => vendorSyncCommand({}));
      await shortenKey(url);
      await succeeds(() => vendorCheckCommand({}));
      const stored = await readFile(manifest, 'utf-8');
      await writeFile(
        manifest,
        stored.replace(`"${url}"`, `"${url.slice(url.lastIndexOf('@') + 1)}"`)
      );

      await succeeds(() => vendorCheckCommand({}));
    }
  );

  it('reports an extra manifest entry under the short key', async () => {
    await configure(`  '@x': ${first}`);
    await writeEntry('@use @x/base');
    await lock();
    await succeeds(() => vendorSyncCommand({}));
    const stored = JSON.parse(await readFile(manifest, 'utf-8')) as {
      dependencies: Record<string, unknown>;
    };
    stored.dependencies['b.com/x'] = stored.dependencies[first];
    await writeFile(manifest, JSON.stringify(stored));
    clearOutput();

    await vendorCheckCommand({});

    expect(process.exitCode).toBe(1);
    expect(printed()).toContain('b.com/x: not present in lockfile');
  });
});
