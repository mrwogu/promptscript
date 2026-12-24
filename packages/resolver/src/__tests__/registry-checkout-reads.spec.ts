import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryCache } from '../registry-cache.js';
import { isRealPathInside } from '../reference-hasher.js';
import { Resolver, type ResolverOptions } from '../resolver.js';

const ACME = 'https://github.com/acme/standards';
const META = '@meta { id: "t" syntax: "1.6.0" }';
const KEPT = 'KEPT-OUT';
const skill = (name: string, extra = ''): string =>
  `---\nname: ${name}\ndescription: d\n${extra}---\nBODY-${name}\n`;

describe('a registry checkout: reads only files of the registry', () => {
  let root: string;
  let checkout: string;
  let project: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'prs-checkout-reads-'));
    project = join(root, 'project');
    mkdirSync(project, { recursive: true });
    const cache = new RegistryCache(join(root, 'cache'));
    checkout = cache.getCachePath(ACME, 'latest');
    write(checkout, { 'dir/own/SKILL.md': skill('own') });
    execFileSync('git', ['-C', checkout, 'init', '-q']);
    await cache.set(ACME, 'latest', 'unknown');
    // Files which are no part of the registry
    write(root, { 'elsewhere.md': skill('elsewhere') + KEPT });
    for (const folder of ['.git', '.GIT', 'sub/.git', '.promptscript-git']) {
      write(checkout, { [`${folder}/notes.md`]: skill('notes') + KEPT });
    }
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function write(directory: string, files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(directory, name)), { recursive: true });
      writeFileSync(join(directory, name), content);
    }
  }

  function link(name: string, target: string): void {
    mkdirSync(dirname(join(checkout, name)), { recursive: true });
    symlinkSync(target, join(checkout, name));
  }

  async function resolve(
    source: string,
    options: Partial<ResolverOptions> = {}
  ): Promise<{ errors: string; output: string }> {
    write(project, { 'project.prs': `${META}\n${source}\n` });
    const resolver = new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      registries: { '@acme': ACME },
      cacheDir: join(root, 'cache'),
      readOnly: true,
      ...options,
    });
    // Resource errors of a skill are thrown.
    try {
      const result = await resolver.resolve(join(project, 'project.prs'));
      return {
        errors: result.errors.map((error) => error.message).join('\n'),
        output: JSON.stringify(result.canonicalAst),
      };
    } catch (error) {
      return { errors: String(error), output: '' };
    }
  }

  const targets = [
    ['the Git folder', '.git/notes.md'],
    ['a Git folder in other letters', '.GIT/notes.md'],
    ['a nested Git folder', 'sub/.git/notes.md'],
    ['the Git folder of a vendored copy', '.promptscript-git/notes.md'],
    ['a file elsewhere', '../../../../../../elsewhere.md'],
    ['nothing', 'absent'],
  ] as const;

  it.each(targets)('should refuse a file which links to %s', async (_name, target) => {
    const to = target.startsWith('..') ? join(root, 'elsewhere.md') : join(checkout, target);
    link('linked.md', to);

    const { errors, output } = await resolve('@use @acme/linked.md');

    expect(errors).not.toBe('');
    expect(output).not.toContain(KEPT);
  });

  it.each(targets)('should refuse a folder with a link to %s', async (_name, target) => {
    const to = target.startsWith('..') ? join(root, 'elsewhere.md') : join(checkout, target);
    link('dir/x/SKILL.md', to);

    const { errors, output } = await resolve('@use @acme/dir');

    expect(errors).toContain('outside the repository');
    expect(output).not.toContain(KEPT);
  });

  it('should refuse a path which names the Git folder', async () => {
    const { errors, output } = await resolve('@use github.com/acme/standards/.git/notes.md');

    expect(errors).not.toBe('');
    expect(output).not.toContain(KEPT);
  });

  it.each([
    ['names the Git folder', '.git/notes.md'],
    ['goes through a linked folder', 'meta/notes.md'],
  ])('should refuse a skill reference which %s', async (_name, reference) => {
    write(checkout, {
      'one/SKILL.md': skill('one', `references:\n  - ${reference}\n`),
      'one/.git/notes.md': KEPT,
    });
    link('one/meta', join(checkout, 'one/.git'));

    const { errors, output } = await resolve('@use @acme/one/SKILL.md');

    expect(errors).toContain('escapes skill directory');
    expect(output).not.toContain(KEPT);
  });

  describe('of the configured Git registry', () => {
    const configured = (): Partial<ResolverOptions> => ({
      registryPath: checkout,
      registries: undefined,
      referenceRoots: { [ACME]: [checkout] },
    });

    it.each(targets)('should refuse a file which links to %s', async (_name, target) => {
      const to = target.startsWith('..') ? join(root, 'elsewhere.md') : join(checkout, target);
      link('@company/linked.md', to);

      const { errors, output } = await resolve('@use @company/linked.md', configured());

      expect(errors).not.toBe('');
      expect(output).not.toContain(KEPT);
    });

    it('should refuse a folder and a skill of it with such a link', async () => {
      link('@company/dir/x/SKILL.md', join(checkout, '.git/notes.md'));
      link('@skills/own/SKILL.md', join(checkout, '.git/notes.md'));

      const folder = await resolve('@use @company/dir', configured());
      const declared = await resolve('@skills { own: { description: "d" } }', configured());

      expect(folder.errors).toContain('outside the repository');
      expect(declared.errors).toContain('outside the repository');
      expect(folder.output + declared.output).not.toContain(KEPT);
    });

    it('should refuse a path which names the Git folder', async () => {
      write(checkout, { '@company/.git/notes.md': skill('notes') + KEPT });

      const { errors, output } = await resolve('@use @company/.git/notes.md', configured());

      expect(errors).toContain('not a file of the registry');
      expect(output).not.toContain(KEPT);
    });

    it('should read its own files', async () => {
      write(checkout, { '@company/a.prs': `${META}\n@context { a: "1" }` });

      const { errors, output } = await resolve('@use @company/a', configured());

      expect(errors).toBe('');
      expect(output).toContain('"1"');
    });
  });

  it('should refuse a folder of the configured registry outside the repository', async () => {
    write(root, { 'other/x/SKILL.md': skill('x') + KEPT });
    link('@company/linked', root);

    const { errors, output } = await resolve('@use @company/linked/other', {
      registryPath: checkout,
      registries: undefined,
    });

    expect(errors).toContain('outside the repository');
    expect(output).not.toContain(KEPT);
  });

  it('should follow the links of a registry folder which is no checkout', async () => {
    const plain = join(root, 'plain');
    write(root, { 'shared/a.prs': `${META}\n@context { shared: "1" }` });
    mkdirSync(join(plain, '@company'), { recursive: true });
    symlinkSync(join(root, 'shared/a.prs'), join(plain, '@company/a.prs'));
    symlinkSync(join(checkout, '.git/notes.md'), join(plain, '@company/b.md'));
    const options = { registryPath: plain, registries: undefined };

    const allowed = await resolve('@use @company/a', options);
    const refused = await resolve('@use @company/b.md', options);

    expect(allowed.errors).toBe('');
    expect(allowed.output).toContain('"1"');
    expect(refused.errors).toContain('not a file of the registry');
    expect(refused.output).not.toContain(KEPT);
  });

  it('should tell which paths are files of the repository', async () => {
    const inside = (path: string): Promise<boolean> =>
      isRealPathInside(join(checkout, path), checkout);

    await expect(inside('dir/own/SKILL.md')).resolves.toBe(true);
    await expect(inside('.git/notes.md')).resolves.toBe(false);
    await expect(inside('.GIT/notes.md')).resolves.toBe(false);
    await expect(inside('absent')).resolves.toBe(false);
  });
});
