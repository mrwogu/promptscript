import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RegistryCache } from '../registry-cache.js';
import { Resolver } from '../resolver.js';

const ACME = 'https://github.com/acme/standards';
const KEPT = 'KEPT-OUT';
const skill = (name: string): string => `---\nname: ${name}\ndescription: d\n---\nBODY-${name}\n`;

describe('the skill files of a registry checkout which are links', () => {
  let root: string;
  let checkout: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'prs-linked-skill-'));
    const cache = new RegistryCache(join(root, 'cache'));
    checkout = cache.getCachePath(ACME, 'latest');
    write(checkout, { 'dir/keep.txt': 'x', 'shared/real.md': skill('real') });
    execFileSync('git', ['-C', checkout, 'init', '-q']);
    await cache.set(ACME, 'latest', 'unknown');
    write(root, { 'elsewhere.md': skill('elsewhere') + KEPT });
    write(checkout, { '.git/notes.md': skill('notes') + KEPT });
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

  async function resolve(use: string): Promise<{ errors: string; output: string }> {
    const project = join(root, 'project');
    write(project, { 'project.prs': `@meta { id: "t" syntax: "1.2.0" }\n@use ${use}\n` });
    const resolver = new Resolver({
      registryPath: join(project, 'registry'),
      localPath: project,
      registries: { '@acme': ACME },
      cacheDir: join(root, 'cache'),
      readOnly: true,
    });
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

  const places = [
    ['the skill of the folder', 'dir/SKILL.md'],
    ['a skill below the folder', 'dir/one/SKILL.md'],
    ['a skill file with the name of its folder', 'dir/one/one.md'],
    ['a skill of a skills folder', 'dir/skills/one/SKILL.md'],
  ] as const;

  const targets = [
    ['a file elsewhere', (): string => join(root, 'elsewhere.md')],
    ['a file of the Git folder', (): string => join(checkout, '.git/notes.md')],
  ] as const;

  describe.each(places)('%s', (_place, path) => {
    it.each(targets)('should be refused when it links to %s', async (_target, to) => {
      link(path, to());

      const { errors, output } = await resolve('@acme/dir');

      expect(errors).toContain('links outside the repository');
      expect(output).not.toContain(KEPT);
    });

    it('should be read when it links to a file of the repository', async () => {
      link(path, join(checkout, 'shared/real.md'));

      const { errors, output } = await resolve('@acme/dir');

      expect(errors).toBe('');
      expect(output).toContain('BODY-real');
    });
  });

  it.each(targets)('should not be imported by name when it links to %s', async (_target, to) => {
    link('dir/named.md', to());

    const { errors, output } = await resolve('@acme/dir/named.md');

    expect(errors).toContain('resolves outside the repository cache boundary');
    expect(output).not.toContain(KEPT);
  });

  it('should leave out a linked context file', async () => {
    write(checkout, { 'dir/SKILL.md': skill('dir') });
    link('dir/CLAUDE.md', join(root, 'elsewhere.md'));

    const { output } = await resolve('@acme/dir');

    expect(output).not.toContain(KEPT);
  });
});
