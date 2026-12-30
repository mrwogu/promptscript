import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Program } from '@promptscript/core';
import { Resolver } from '../resolver.js';
import { isTempInRepository } from './temp-repository.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const SECRET = `${META}\n@context { secret: "OUTSIDE" }`;
const SKILL = '---\nname: linked\ndescription: d\n---\nOUTSIDE\n';

describe('relative imports of a file of the registry folder', () => {
  let root: string;
  let project: string;
  let registry: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'prs-registry-paths-'));
    project = join(root, 'project');
    registry = join(root, 'registry');
    write('registry/@company/keep.prs', META);
    write('secret.prs', SECRET);
    write('outside/linked/SKILL.md', SKILL);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(name: string, content: string): void {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }

  async function resolve(
    statement: string,
    registryPath = registry
  ): Promise<{ errors: string; output: string; blocks: Program['blocks'] }> {
    write('project/project.prs', `${META}\n${statement}`);
    const resolver = new Resolver({ registryPath, localPath: project });
    const result: { ast: Program | null; errors: { message: string }[] } = await resolver
      .resolve(join(project, 'project.prs'))
      .catch((error: Error) => ({ ast: null, errors: [error] }));
    return {
      errors: result.errors.map((error) => error.message).join('\n'),
      output: JSON.stringify(result.ast),
      blocks: result.ast?.blocks ?? [],
    };
  }

  it('should resolve them from the folder of the file', async () => {
    write('registry/@company/a.prs', `${META}\n@use ./b\n@inherit ../core/base`);
    write('registry/@company/b.prs', `${META}\n@context { b: "1" }`);
    write('registry/core/base.prs', `${META}\n@context { base: "1" }`);

    const { errors, output } = await resolve('@use @company/a');

    expect(errors).toBe('');
    expect(output).toContain('"base":"1"');
    expect(output).toContain('"b":"1"');
  });

  it.each([
    ['a path above the registry', '@use ../../secret'],
    ['a path into the project', '@use ../../project/project'],
    ['a path of @inherit', '@inherit ../../secret'],
    ['an inline @use', '@skills { s: { description: "d" content: """M""" }\n@use ../../secret }'],
  ])('should stop at the registry folder for %s', async (_name, statement) => {
    write('registry/@company/a.prs', `${META}\n${statement}`);

    const { errors, output } = await resolve('@use @company/a');

    expect(errors).toContain('outside the registry');
    expect(output).not.toContain('OUTSIDE');
  });

  it.skipIf(isTempInRepository()).each([
    ['a file', './link', 'link.prs', 'secret.prs', 'not a file of the registry'],
    ['a folder', './folder/secret', 'folder', '.', 'not a file of the registry'],
    ['a directory import', './dir', 'dir', 'outside', 'File not found'],
  ])('should not follow a symlink to %s outside it', async (_name, path, link, target, error) => {
    symlinkSync(join(root, target), join(registry, '@company', link));
    write('registry/@company/a.prs', `${META}\n@use ${path}`);

    const { errors, output } = await resolve('@use @company/a');

    expect(errors).toContain(error);
    expect(output).not.toContain('OUTSIDE');
  });

  it.skipIf(isTempInRepository()).each([
    ['of the folder', 'skills/SKILL.md'],
    ['of a folder in it', 'skills/linked/SKILL.md'],
    ['named like its folder', 'skills/linked/linked.md'],
  ])('should refuse a symlinked skill file %s in a directory import', async (_name, file) => {
    write('registry/@company/skills/own/SKILL.md', '---\nname: own\ndescription: d\n---\nOWN\n');
    mkdirSync(dirname(join(registry, '@company', file)), { recursive: true });
    symlinkSync(join(root, 'outside/linked/SKILL.md'), join(registry, '@company', file));
    write('registry/@company/a.prs', `${META}\n@use ./skills`);

    const { errors, output } = await resolve('@use @company/a');

    expect(errors).toContain('links outside the repository');
    expect(output).not.toContain('OUTSIDE');
  });

  it('should follow a symlink which stays in the registry', async () => {
    write('registry/@core/base.prs', `${META}\n@context { base: "1" }`);
    symlinkSync(join(registry, '@core'), join(registry, '@company', 'core'));
    write('registry/@company/a.prs', `${META}\n@use ./core/base`);

    const { errors, output } = await resolve('@use @company/a');

    expect(errors).toBe('');
    expect(output).toContain('"base":"1"');
  });

  it('should keep the project as the bound of a registry inside it', async () => {
    write('project/registry/@company/a.prs', `${META}\n@use ../../shared`);
    write('project/shared.prs', `${META}\n@context { shared: "1" }`);

    const { errors, output } = await resolve('@use @company/a', join(project, 'registry'));

    expect(errors).toBe('');
    expect(output).toContain('"shared":"1"');
  });
});
