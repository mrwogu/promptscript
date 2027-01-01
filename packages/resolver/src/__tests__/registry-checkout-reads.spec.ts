import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverNativeContent } from '../auto-discovery.js';
import { createEditorResolver } from '../editor-resolver.js';
import { RegistryCache } from '../registry-cache.js';
import { isRealPathInside } from '../reference-hasher.js';
import { createResolver, type ResolverOptions } from '../resolver.js';
import { isTempInRepository } from './temp-repository.js';
import { editorWithEveryFile } from './editor-text.js';

const ACME = 'https://github.com/acme/standards';
import { expectNoGit, skipWhereGitIsNotNoticed } from './no-git.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const KEPT = 'KEPT-OUT';
const skill = (name: string, extra = ''): string =>
  `---\nname: ${name}\ndescription: d\n${extra}---\nBODY-${name}\n`;

describe.each([
  ['with the text on the disk', false, undefined],
  ['with the text of an editor', false, editorWithEveryFile(KEPT)],
  ['without Git', true, undefined],
  ['without Git, with the text of an editor', true, editorWithEveryFile(KEPT)],
] as const)(
  'a registry checkout: reads only files of the registry, %s',
  (_run, withoutGit, unsavedText) => {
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
      const author = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
      execFileSync('git', ['-C', checkout, ...author, 'commit', '-q', '--allow-empty', '-m', 't']);
      await cache.set(ACME, 'latest', 'unknown');
      // Files which are no part of the registry
      write(root, { 'elsewhere.md': skill('elsewhere') + KEPT });
      for (const folder of ['.git', '.GIT', 'sub/.git', '.promptscript-git']) {
        write(checkout, { [`${folder}/notes.md`]: skill('notes') + KEPT });
      }
    });
    beforeEach((context) => {
      if (withoutGit) skipWhereGitIsNotNoticed(context);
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

    function resolve(
      ...args: Parameters<typeof resolveProject>
    ): ReturnType<typeof resolveProject> {
      const run = (): ReturnType<typeof resolveProject> => resolveProject(...args);
      return withoutGit ? expectNoGit(root, run) : run();
    }

    async function resolveProject(
      source: string,
      options: Partial<ResolverOptions> = {}
    ): Promise<{ errors: string; output: string }> {
      write(project, { 'project.prs': `${META}\n${source}\n` });
      const create = withoutGit ? createEditorResolver : createResolver;
      // An editor reads a registry folder outside of the project only when it is a checkout
      const directory = options.registryPath ?? join(project, 'registry');
      const resolver = create({
        ...(withoutGit && { registryRepository: { directory, urls: ['https://github.com/a/b'] } }),
        registryPath: join(project, 'registry'),
        localPath: project,
        registries: { '@acme': ACME },
        cacheDir: join(root, 'cache'),
        readOnly: true,
        unsavedText,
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
      ['names the Git folder', '.git/notes.md', 'the .git folder is not allowed'],
      ['goes through a linked folder', 'meta/notes.md', 'escapes skill directory'],
    ])('should refuse a skill reference which %s', async (_name, reference, message) => {
      write(checkout, {
        'one/SKILL.md': skill('one', `references:\n  - ${reference}\n`),
        'one/.git/notes.md': KEPT,
      });
      link('one/meta', join(checkout, 'one/.git'));

      const { errors, output } = await resolve('@use @acme/one/SKILL.md');

      expect(errors).toContain(message);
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

      // Without Git the link is not followed, so nobody knows that it is a folder
      expect(errors).toContain(
        withoutGit ? 'is not a file of the registry' : 'outside the repository'
      );
      expect(output).not.toContain(KEPT);
    });

    it.skipIf(isTempInRepository())(
      'should keep the links of a registry folder which is no checkout in it',
      async () => {
        const plain = join(root, 'plain');
        write(plain, { 'shared/a.prs': `${META}\n@context { shared: "1" }` });
        mkdirSync(join(plain, '@company/x'), { recursive: true });
        symlinkSync('../shared/a.prs', join(plain, '@company/a.prs'));
        symlinkSync(join(root, 'elsewhere.md'), join(plain, '@company/c.md'));
        symlinkSync(join(root, 'elsewhere.md'), join(plain, '@company/x/SKILL.md'));
        symlinkSync(join(checkout, '.git/notes.md'), join(plain, '@company/b.md'));
        const options = { registryPath: plain, registries: undefined };

        const allowed = await resolve('@use @company/a', options);
        const refused = await resolve('@use @company/b.md', options);
        const outside = await resolve('@use @company/c.md', options);
        const folder = await resolve('@use @company', options);

        expect(allowed.errors).toBe('');
        expect(allowed.output).toContain('"1"');
        expect(refused.errors).toContain('not a file of the registry');
        expect(outside.errors).toContain('not a file of the registry');
        expect(folder.errors).not.toBe('');
        expect(refused.output + outside.output + folder.output).not.toContain(KEPT);
      }
    );

    it.each(['.promptscript-git', '.GIT', 'sub/.promptscript-git'])(
      'should not scan the folder %s',
      async (folder) => {
        link(`dir/${folder}/x/SKILL.md`, join(root, 'elsewhere.md'));

        const scanned = await resolve('@use @acme/dir');

        expect(scanned.errors).toBe('');
        expect(scanned.output).toContain('BODY-own');
        expect(scanned.output).not.toContain(KEPT);
      }
    );

    it('should not discover skills in a folder of Git data', async () => {
      link('dir/.GIT/SKILL.md', join(root, 'elsewhere.md'));

      const discovered = await discoverNativeContent(join(checkout, 'dir'));

      expect(JSON.stringify(discovered)).not.toContain(KEPT);
    });

    it.each(['SKILL.md', 'x/SKILL.md', 'CLAUDE.md'])(
      'should check the file %s before it discovers it',
      async (name) => {
        const text = name === 'CLAUDE.md' ? KEPT : skill('x') + KEPT;
        write(checkout, { [`found/${name}`]: text });
        const read = discoverNativeContent(join(checkout, 'found'), undefined, () =>
          Promise.resolve(false)
        );

        const outcome = await read.then(
          (ast) => JSON.stringify(ast),
          (error: unknown) => String(error)
        );

        expect(outcome).not.toContain(KEPT);
      }
    );

    it.each(['SKILL.md', 'x/SKILL.md', 'x/x.md'])(
      'should check the file %s before the scan reads it',
      async (name) => {
        write(checkout, { [`found/${name}`]: skill('x') + KEPT });
        const create = withoutGit ? createEditorResolver : createResolver;
        const resolver = create({
          registryPath: join(root, 'none'),
          localPath: project,
          unsavedText,
        });
        const scan = (
          resolver as unknown as {
            scanDirectoryForSkills(
              dir: string,
              errors: unknown[],
              mayRead: (path: string) => boolean
            ): Promise<unknown>;
          }
        ).scanDirectoryForSkills(join(checkout, 'found'), [], () => false);

        await expect(scan).rejects.toThrow('links outside');
      }
    );

    describe('of a registry folder inside the project', () => {
      const local = (): Partial<ResolverOptions> => ({
        registryPath: join(project, 'registry'),
        registries: undefined,
        projectRoot: project,
      });

      it('should read its files, also through links, in a project under Git', async () => {
        write(project, {
          '.git/notes.md': skill('notes') + KEPT,
          'registry/@company/a.prs': `${META}\n@use ../../shared/a\n`,
          'shared/a.prs': `${META}\n@context { a: "1" }`,
          'shared/b.prs': `${META}\n@context { b: "2" }`,
        });
        symlinkSync('../../shared/b.prs', join(project, 'registry/@company/b.prs'));
        symlinkSync(join(project, '.git/notes.md'), join(project, 'registry/@company/c.md'));

        const own = await resolve('@use @company/a', local());
        const linked = await resolve('@use @company/b', local());
        const refused = await resolve('@use @company/c.md', local());

        expect(own.errors + linked.errors).toBe('');
        expect(own.output).toContain('"1"');
        expect(linked.output).toContain('"2"');
        expect(refused.errors).toContain('not a file of the registry');
        expect(refused.output).not.toContain(KEPT);
      });

      it('should not follow its links out of the project', async () => {
        mkdirSync(join(project, 'registry/@company'), { recursive: true });
        symlinkSync(join(root, 'elsewhere.md'), join(project, 'registry/@company/a.md'));

        const { errors, output } = await resolve('@use @company/a.md', local());

        expect(errors).toContain('not a file of the registry');
        expect(output).not.toContain(KEPT);
      });

      it('should read a folder which is a link out of the project', async () => {
        write(root, { 'real/@company/a.prs': `${META}\n@context { a: "1" }` });
        symlinkSync(join(root, 'real'), join(project, 'registry'));

        const { errors, output } = await resolve('@use @company/a', local());

        expect(errors).toBe('');
        expect(output).toContain('"1"');
      });

      it('should keep the rules of a checkout which is inside the project', async () => {
        const registry = join(project, 'cache/registry');
        write(registry, { '.git/notes.md': KEPT, '@company/keep.txt': 'k' });
        symlinkSync(join(root, 'elsewhere.md'), join(registry, '@company/a.md'));

        const { errors, output } = await resolve('@use @company/a.md', {
          ...local(),
          registryPath: registry,
        });

        expect(errors).toContain('not a file of the registry');
        expect(output).not.toContain(KEPT);
      });
    });

    it('should apply the registry rules to a file which is also in the project', async () => {
      link('@company/a.md', join(root, 'elsewhere.md'));
      link('@skills/own/SKILL.md', join(root, 'elsewhere.md'));
      // The registry folder is inside the project, and is a checkout.
      const options = {
        registryPath: checkout,
        registries: undefined,
        projectRoot: root,
      };

      const file = await resolve('@use @company/a.md', options);
      const declared = await resolve('@skills { own: { description: "d" } }', options);

      expect(file.errors).toContain('not a file of the registry');
      expect(declared.errors).toContain('outside the repository');
      expect(file.output + declared.output).not.toContain(KEPT);
    });

    it('should tell which paths are files of the repository', async () => {
      const inside = (path: string): Promise<boolean> =>
        isRealPathInside(join(checkout, path), checkout);

      await expect(inside('dir/own/SKILL.md')).resolves.toBe(true);
      await expect(inside('.git/notes.md')).resolves.toBe(false);
      await expect(inside('.GIT/notes.md')).resolves.toBe(false);
      await expect(inside('absent')).resolves.toBe(false);
    });
  }
);
