import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultServices } from '../services.js';
import { loadManifest, ManifestLoadError } from '../utils/manifest-loader.js';

const MANIFEST = `version: '1'
meta:
  name: Sample
  description: Sample registry
  lastUpdated: '2026-01-28'
namespaces: {}
catalog: []
`;

describe('registry manifest behind links', () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-manifest-')));
    mkdirSync(join(root, 'outside'));
    mkdirSync(join(root, 'project/registry/files'), { recursive: true });
    writeFileSync(join(root, 'outside/registry-manifest.yaml'), MANIFEST);
    writeFileSync(join(root, 'project/registry/files/manifest.yaml'), MANIFEST);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  const manifestPath = (): string => join(root, 'project/registry/registry-manifest.yaml');
  const load = async (registryPath = './registry'): Promise<string> => {
    const services = { ...createDefaultServices(), cwd: join(root, 'project') };
    const { manifest } = await loadManifest({ registryPath, useCache: false }, services);
    return manifest.meta.name;
  };

  it('should read a normal file', async () => {
    writeFileSync(manifestPath(), MANIFEST);

    await expect(load()).resolves.toBe('Sample');
  });

  it('should read a link to a file of the registry folder', async () => {
    symlinkSync('files/manifest.yaml', manifestPath());

    await expect(load()).resolves.toBe('Sample');
  });

  it('should read a registry folder which is a link', async () => {
    symlinkSync(join(root, 'outside'), join(root, 'project/shared'));

    await expect(load('./shared')).resolves.toBe('Sample');
  });

  it.each([
    ['an absolute link', (): string => join(root, 'outside/registry-manifest.yaml')],
    ['a relative link', (): string => '../../outside/registry-manifest.yaml'],
  ])('should not read %s to a file outside of the registry folder', async (_name, target) => {
    symlinkSync(target(), manifestPath());
    const services = { ...createDefaultServices(), cwd: join(root, 'project') };
    const readFile = vi.fn(services.fs.readFile);
    services.fs = { ...services.fs, readFile: readFile as unknown as typeof services.fs.readFile };

    const loading = loadManifest({ registryPath: './registry', useCache: false }, services);

    await expect(loading).rejects.toThrow(ManifestLoadError);
    await expect(loading).rejects.toThrow('outside of its folder');
    expect(readFile).not.toHaveBeenCalled();
  });
});
