import { execFileSync } from 'node:child_process';
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { discoverNativeContent } from '../auto-discovery.js';
import { MAX_SMALL_FILE_BYTES, readBoundedRegularFile, readRegularText } from '../regular-file.js';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';
import { collectSkillResources } from '../skill-resources.js';
import { discoverSkillResources, parseSkillMd } from '../skills.js';
import { loadVendorManifest, VENDOR_MANIFEST_FILE } from '../vendor-manifest.js';

const SKILL = '---\nname: demo\ndescription: Demo\n---\nBody\n';
const REFUSED = /Link not allowed: .*\.skillignore leads outside its repository/;

let root: string;
let project: string;
let skill: string;

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'prs-regular-files-')));
  project = join(root, 'project');
  skill = join(project, '.promptscript', 'skills', 'demo');
  await mkdir(skill, { recursive: true });
  await writeFile(join(skill, 'SKILL.md'), SKILL);
  await writeFile(join(skill, 'keep.txt'), 'keep');
  await writeFile(join(skill, 'draft.txt'), 'draft');
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const names = (files: readonly { relativePath: string }[]): string[] =>
  files.map((file) => file.relativePath).filter((name) => name.endsWith('.txt'));

async function resolveProject(): Promise<{ text: string; errors: string[] }> {
  const local = join(project, '.promptscript');
  const file = join(local, 'project.prs');
  await writeFile(file, '@meta { id: "p" syntax: "1.7.0" }\n@skills {\n  demo: {}\n}\n');
  const resolver = new Resolver({
    registryPath: join(project, 'registry'),
    localPath: local,
    projectRoot: project,
    cache: false,
  });
  const result = await resolver.resolve(file);
  return { text: JSON.stringify(result.ast), errors: result.errors.map((e) => e.message) };
}

describe.skipIf(process.platform === 'win32')('linked skill ignore file', () => {
  it.each([true, false])(
    'follows a link inside the project, in a Git repository: %s',
    async (git) => {
      if (git) await mkdir(join(project, '.git'));
      await writeFile(join(project, 'shared.ignore'), 'draft.txt\n');
      await symlink('../../../shared.ignore', join(skill, '.skillignore'));

      const { text, errors } = await resolveProject();

      expect(errors).toEqual([]);
      expect(text).toContain('keep.txt');
      expect(text).not.toContain('draft.txt');
    }
  );

  it('follows a link to the repository above the project', async () => {
    await mkdir(join(root, '.git'));
    await writeFile(join(root, 'shared.ignore'), 'draft.txt\n');
    await symlink('../../../../shared.ignore', join(skill, '.skillignore'));

    const { text, errors } = await resolveProject();

    expect(errors).toEqual([]);
    expect(text).not.toContain('draft.txt');
  });

  it('follows a link inside a registry folder', async () => {
    const registry = join(root, 'registry');
    const folder = join(registry, '@team', 'demo');
    await mkdir(folder, { recursive: true });
    await writeFile(join(registry, 'shared.ignore'), 'draft.txt\n');
    await writeFile(join(folder, 'draft.txt'), 'draft');
    await symlink('../../shared.ignore', join(folder, '.skillignore'));

    const files = await discoverSkillResources(folder, undefined, [], [registry, project]);

    expect(names(files)).toEqual([]);
  });

  it('names a link which leads out of the project', async () => {
    await writeFile(join(root, 'other.ignore'), 'draft.txt\n');
    await symlink(join(root, 'other.ignore'), join(skill, '.skillignore'));

    const { errors } = await resolveProject().catch((error: Error) => ({
      errors: [error.message],
    }));

    expect(errors.join('\n')).toMatch(REFUSED);
  });

  it('does not take a file of the project for a skill of another repository', async () => {
    const clone = join(project, 'clone');
    await mkdir(join(clone, '.git'), { recursive: true });
    await writeFile(join(clone, 'SKILL.md'), SKILL);
    await writeFile(join(project, 'shared.ignore'), 'draft.txt\n');
    await symlink('../shared.ignore', join(clone, '.skillignore'));
    const file = join(clone, 'SKILL.md');

    const { errors } = await collectSkillResources(file, parseSkillMd(SKILL, file), undefined, [
      project,
    ]);

    expect(errors.map((error) => error.message).join('\n')).toMatch(REFUSED);
  });

  it('names the link in the shared folder of the project', async () => {
    const shared = join(project, '.promptscript', 'shared');
    await mkdir(shared);
    await writeFile(join(root, 'other.ignore'), 'draft.txt\n');
    await symlink(join(root, 'other.ignore'), join(shared, '.skillignore'));

    const { errors } = await resolveProject().catch((error: Error) => ({
      errors: [error.message],
    }));

    expect(errors.join('\n')).toMatch(REFUSED);
  });

  it('has no rules when the target of the link is missing', async () => {
    await symlink('missing.ignore', join(skill, '.skillignore'));

    expect(names(await discoverSkillResources(skill)).sort()).toEqual(['draft.txt', 'keep.txt']);
  });
});

describe('skill ignore file which is no small text file', () => {
  it('reports one which is too large', async () => {
    await writeFile(join(skill, '.skillignore'), '#'.repeat(MAX_SMALL_FILE_BYTES + 1));

    await expect(discoverSkillResources(skill)).rejects.toThrow('Skill ignore file exceeds');
  });

  it.skipIf(process.platform === 'win32')('reports one which is no regular file', async () => {
    execFileSync('mkfifo', [join(skill, '.skillignore')]);

    await expect(discoverSkillResources(skill)).rejects.toThrow(
      'Skill ignore file is not a regular file'
    );
  });
});

// chmod takes no rights from root, and none on Windows
describe.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'skill ignore file which may not be read',
  () => {
    beforeEach(async () => {
      await writeFile(join(skill, '.skillignore'), 'draft.txt\n');
      await chmod(join(skill, '.skillignore'), 0o000);
    });

    it('is an error which names the file', async () => {
      await expect(discoverSkillResources(skill)).rejects.toThrow(
        `Cannot read the skill ignore file ${join(skill, '.skillignore')}`
      );
    });

    it('fails the resolution of the project', async () => {
      const { errors } = await resolveProject().catch((error: Error) => ({
        errors: [error.message],
      }));

      expect(errors.join('\n')).toContain('Cannot read the skill ignore file');
    });
  }
);

describe.skipIf(process.platform === 'win32')('registry folder without Git', () => {
  it('follows a link to a shared ignore file in native content', async () => {
    const registry = join(root, 'registry');
    await mkdir(join(registry, 'demo'), { recursive: true });
    await writeFile(join(registry, 'demo', 'SKILL.md'), SKILL);
    await writeFile(join(registry, 'demo', 'keep.txt'), 'keep');
    await writeFile(join(registry, 'demo', 'draft.txt'), 'draft');
    await writeFile(join(registry, 'shared.ignore'), 'draft.txt\n');
    await symlink('../shared.ignore', join(registry, 'demo', '.skillignore'));

    const text = JSON.stringify(await discoverNativeContent(registry));

    expect(text).toContain('keep.txt');
    expect(text).not.toContain('draft.txt');
  });
});

describe('vendor manifest', () => {
  it.skipIf(process.platform === 'win32')('is not read through a link', async () => {
    await writeFile(join(root, 'manifest.json'), '{"version":1,"dependencies":{}}');
    await symlink(join(root, 'manifest.json'), join(project, VENDOR_MANIFEST_FILE));

    await expect(loadVendorManifest(project)).rejects.toThrow(
      'Vendor manifest is not a regular file'
    );
  });

  it('is read as a regular file', async () => {
    await writeFile(join(project, VENDOR_MANIFEST_FILE), '{"version":1,"dependencies":{}}');

    expect(await loadVendorManifest(project)).toEqual({ version: 1, dependencies: {} });
  });
});

describe('metadata of a cached repository', () => {
  it.skipIf(process.platform === 'win32')('is not read through a link', async () => {
    const cache = new RegistryCache(join(root, 'cache'));
    const url = 'https://github.com/acme/base';
    await cache.set(url, 'main', 'a'.repeat(40));
    const file = join(cache.getCachePath(url, 'main'), '.prs-registry-meta.json');
    await rm(file);
    await writeFile(join(root, 'meta.json'), JSON.stringify({ commit: 'b', cachedAt: Date.now() }));
    await symlink(join(root, 'meta.json'), file);

    expect(await cache.getMeta(url, 'main')).toBeNull();
    expect(await cache.isStale(url, 'main', 60_000)).toBe(true);
  });
});

describe('regular file reader', () => {
  it('reads up to the limit', async () => {
    const file = join(root, 'small.txt');
    await writeFile(file, 'abc');

    expect((await readBoundedRegularFile(file, 3, 'File')).toString()).toBe('abc');
    await expect(readBoundedRegularFile(file, 2, 'File')).rejects.toThrow('File exceeds 2 bytes');
  });

  it('refuses a folder', async () => {
    await expect(readBoundedRegularFile(root, 3, 'File')).rejects.toThrow('not a regular file');
  });

  it('refuses a file which becomes another thing after the first check', async () => {
    const file = join(root, 'small');
    await writeFile(file, 'abc');
    const handle = await open(file);
    const stat = vi.spyOn(Object.getPrototypeOf(handle) as typeof handle, 'stat');
    await handle.close();
    stat.mockResolvedValue(await lstat(root));

    const read = readBoundedRegularFile(file, 3, 'File').finally(() => stat.mockRestore());

    await expect(read).rejects.toThrow('not a regular file');
  });

  it.skipIf(process.platform === 'win32')('reads a text only from a regular file', async () => {
    const pipe = join(root, 'pipe');
    execFileSync('mkfifo', [pipe]);

    await expect(readRegularText(pipe)).rejects.toThrow('Not a regular file');
  });
});

vi.setConfig({ testTimeout: 20_000 });
