import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Compiler } from '../compiler.js';

const tempDirs: string[] = [];

async function setupSymlinkedProject(): Promise<{
  realRoot: string;
  linkRoot: string;
  registry: string;
}> {
  const dir = await mkdtemp(join(tmpdir(), 'prs-symlink-root-'));
  tempDirs.push(dir);

  const realRoot = join(dir, 'real');
  const linkRoot = join(dir, 'link');
  const registry = join(dir, 'registry');
  await mkdir(join(realRoot, 'src'), { recursive: true });
  await mkdir(registry, { recursive: true });
  await symlink(realRoot, linkRoot, 'dir');

  await writeFile(
    join(realRoot, 'src', 'guards.prs'),
    '@meta { id: "guards" syntax: "1.1.0" }\n\n@guards {\n  rules: ["Be concise"]\n}\n'
  );
  await writeFile(
    join(realRoot, 'src', 'project.prs'),
    '@meta { id: "app" syntax: "1.1.0" }\n\n@use ./guards\n'
  );
  await writeFile(
    join(realRoot, 'src', 'missing.prs'),
    '@meta { id: "app" syntax: "1.1.0" }\n\n@use ./does-not-exist\n'
  );
  await writeFile(
    join(realRoot, 'src', 'escape.prs'),
    '@meta { id: "escape" syntax: "1.1.0" }\n\n@use ../../outside\n'
  );
  await writeFile(
    join(dir, 'outside.prs'),
    '@meta { id: "outside" syntax: "1.1.0" }\n\n@guards {\n  rules: ["Nope"]\n}\n'
  );

  return { realRoot, linkRoot, registry };
}

function compileEntry(registryPath: string, projectRoot: string, entryPath: string) {
  const compiler = new Compiler({
    resolver: { registryPath, projectRoot },
    validator: {},
    formatters: ['claude'],
  });
  return compiler.compile(entryPath);
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('Compiler with symlinked projectRoot and entry path spellings', () => {
  it.each([
    ['real projectRoot and symlinked entry', 'realRoot', 'linkRoot'],
    ['symlinked projectRoot and real entry', 'linkRoot', 'realRoot'],
  ] as const)('resolves relative imports with %s', async (_label, rootKey, entryKey) => {
    const project = await setupSymlinkedProject();
    const result = await compileEntry(
      project.registry,
      project[rootKey],
      join(project[entryKey], 'src', 'project.prs')
    );

    expect(result.errors).toEqual([]);
    expect(result.success).toBe(true);
  });

  it('reports a missing relative import instead of path traversal through a symlinked entry', async () => {
    const project = await setupSymlinkedProject();
    const result = await compileEntry(
      project.registry,
      project.realRoot,
      join(project.linkRoot, 'src', 'missing.prs')
    );

    const message = result.errors.map((err) => err.message).join('\n');
    expect(result.success).toBe(false);
    expect(message).toContain('File not found:');
    expect(message).toContain('does-not-exist.prs');
    expect(message).not.toContain('Path traversal outside project root');
  });

  it('still refuses relative imports that traverse outside the project root', async () => {
    const project = await setupSymlinkedProject();
    const result = await compileEntry(
      project.registry,
      project.realRoot,
      join(project.linkRoot, 'src', 'escape.prs')
    );

    expect(result.success).toBe(false);
    expect(result.errors.map((err) => err.message).join('\n')).toContain(
      'Path traversal outside project root is not allowed: ../../outside'
    );
  });
});
