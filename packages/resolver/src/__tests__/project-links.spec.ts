import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Resolver } from '../resolver.js';
import { editorWithEveryFile } from './editor-text.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const MARK = 'LINKED-TEXT';
const skill = (body: string, name = 's'): string =>
  `---\nname: ${name}\ndescription: d\n---\n${body}\n`;
const prs = `${META}\n@context { a: "${MARK}" }`;

const probe = mkdtempSync(join(tmpdir(), 'prs-Case-'));
const ignoresCase = existsSync(probe.replace('prs-Case-', 'prs-case-'));
rmSync(probe, { recursive: true });

describe.each([
  ['with the text on the disk', undefined],
  ['with the text of an editor', editorWithEveryFile(MARK)],
])('links of project files, %s', (_text, unsavedText) => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'prs-links-')));
    write({
      'repo/.git/HEAD': 'x',
      'repo/.git/notes.md': MARK,
      'repo/shared/a.prs': prs,
      'repo/shared/a.md': skill(MARK, 'a'),
      'repo/shared/skill/SKILL.md': skill(MARK),
      'repo/shared/dir/x/SKILL.md': skill(MARK, 'x'),
      'repo/shared/agent.md': `---\nname: helper\ndescription: d\ntools: Read\n---\n${MARK}\n`,
      'repo/shared/command.md': `---\ndescription: d\n---\n${MARK}\n`,
      'outside/a.prs': prs,
      'outside/a.md': skill(MARK, 'a'),
      'outside/skill/SKILL.md': skill(MARK),
      'outside/dir/x/SKILL.md': skill(MARK, 'x'),
      'outside/agent.md': `---\nname: helper\ndescription: d\ntools: Read\n---\n${MARK}\n`,
      'outside/command.md': `---\ndescription: d\n---\n${MARK}\n`,
    });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, name)), { recursive: true });
      writeFileSync(join(root, name), content);
    }
  }

  function link(name: string, target: string): void {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    symlinkSync(join(root, target), join(root, name));
  }

  async function resolve(
    source: string,
    project = 'repo/app',
    registry = 'none'
  ): Promise<{ errors: string; output: string }> {
    write({ [`${project}/.promptscript/project.prs`]: `${META}\n${source}\n` });
    const resolver = new Resolver({
      registryPath: join(root, registry),
      localPath: join(root, project, '.promptscript'),
      projectRoot: join(root, project),
      cacheDir: join(root, 'cache'),
      skills: { universalDir: '.agents' },
      unsavedText,
    });
    try {
      const result = await resolver.resolve(join(root, project, '.promptscript/project.prs'));
      return {
        errors: result.errors.map((error) => error.message).join('\n'),
        output: JSON.stringify(result.canonicalAst),
      };
    } catch (error) {
      return { errors: String(error), output: '' };
    }
  }

  const reads = [
    ['a .prs import', '.promptscript/a.prs', 'a.prs', '@use ./a'],
    ['a .md import', '.promptscript/a.md', 'a.md', '@use ./a.md'],
    ['a folder import below a link', '.promptscript/up', '', '@use ./up/dir'],
    ['a SKILL.md', '.promptscript/skills/s/SKILL.md', 'skill/SKILL.md', '@skills { s: {} }'],
    ['a skill folder', '.promptscript/skills/s', 'skill', '@skills { s: {} }'],
    ['the skills folder', '.promptscript/skills', 'dir', '@context { b: "1" }'],
    ['a SKILL.md of the universal folder', '.agents/skills/s/SKILL.md', 'skill/SKILL.md', ''],
    ['the shared folder', '.promptscript/shared', 'dir', '@skills { s: { content: "c" } }'],
    ['the commands folder', '.promptscript/commands', '', '@context { b: "1" }'],
    ['the agents folder', '.promptscript/agents', '', '@context { b: "1" }'],
  ] as const;

  it.each(reads)(
    'should refuse %s which leads out of the repository',
    async (_name, name, target, source) => {
      link(`repo/app/${name}`, join('outside', target));

      const { errors, output } = await resolve(source);

      expect(errors).toContain('Link not allowed');
      expect(errors).toContain(join(root, 'repo/app', name));
      expect(errors).toContain('outside the Git repository of the project');
      expect(output).not.toContain(MARK);
    }
  );

  it.each(reads)(
    'should read %s which leads into the repository',
    async (_name, name, target, source) => {
      link(`repo/app/${name}`, join('repo/shared', target));

      const { errors } = await resolve(source);

      expect(errors).not.toContain('Link not allowed');
    }
  );

  it.each([
    ['a .prs import', '.promptscript/a.prs', 'repo/shared/a.prs', '@use ./a'],
    [
      'a SKILL.md',
      '.promptscript/skills/s/SKILL.md',
      'repo/shared/skill/SKILL.md',
      '@skills { s: {} }',
    ],
  ])('should use the text of %s shared in a monorepo', async (_name, name, target, source) => {
    link(`repo/app/${name}`, target);

    const { errors, output } = await resolve(source);

    expect(errors).toBe('');
    expect(output).toContain(MARK);
  });

  it('should refuse a link to the Git data of the repository', async () => {
    link('repo/app/.promptscript/a.md', 'repo/.git/notes.md');

    const { errors, output } = await resolve('@use ./a.md');

    expect(errors).toContain('in the Git data of');
    expect(output).not.toContain(MARK);
  });

  it('should keep a link inside a project which is no Git repository', async () => {
    write({ 'plain/lib/a.prs': prs });
    link('plain/.promptscript/a.prs', 'plain/lib/a.prs');

    const { errors, output } = await resolve('@use ./a', 'plain');

    expect(errors).toBe('');
    expect(output).toContain(MARK);
  });

  it('should refuse a link out of a project which is no Git repository', async () => {
    link('plain/.promptscript/a.prs', 'outside/a.prs');

    const { errors } = await resolve('@use ./a', 'plain');

    expect(errors).toContain('outside the project');
  });

  it.each([
    ['a worktree', 'gitdir: /main/.git/worktrees/w'],
    ['a submodule', 'gitdir: ../../.git/modules/w'],
  ])('should treat %s, where .git is a file, as the repository', async (_name, content) => {
    write({ 'repo/w/.git': content, 'repo/w/lib/a.prs': prs });
    link('repo/w/app/.promptscript/a.prs', 'repo/w/lib/a.prs');
    link('repo/w/app/.promptscript/up.prs', 'repo/shared/a.prs');

    const inside = await resolve('@use ./a', 'repo/w/app');
    const above = await resolve('@use ./up', 'repo/w/app');

    expect(inside.errors).toBe('');
    expect(above.errors).toContain('Link not allowed');
  });

  it('should keep a link into a submodule of the repository', async () => {
    write({ 'repo/sub/.git': 'gitdir: ../.git/modules/sub', 'repo/sub/a.prs': prs });
    link('repo/app/.promptscript/a.prs', 'repo/sub/a.prs');

    const { errors } = await resolve('@use ./a');

    expect(errors).toBe('');
  });

  it('should not count a repository in the home folder for a project below it', async () => {
    vi.stubEnv('HOME', join(root, 'repo'));
    link('repo/app/.promptscript/a.prs', 'repo/shared/a.prs');

    const { errors } = await resolve('@use ./a');

    expect(errors).toContain('outside the project');
  });

  it('should keep the links of a project which is the home repository', async () => {
    vi.stubEnv('HOME', join(root, 'repo'));
    link('repo/.promptscript/a.prs', 'repo/shared/a.prs');

    const { errors } = await resolve('@use ./a', 'repo');

    expect(errors).toBe('');
  });

  it('should read a project which is reached through a link', async () => {
    write({ 'repo/app/lib/a.prs': prs });
    link('repo/app/.promptscript/a.prs', 'repo/app/lib/a.prs');
    link('via', 'repo/app');

    const { errors, output } = await resolve('@use ./a', 'via');

    expect(errors).toBe('');
    expect(output).toContain(MARK);
  });

  it('should refuse a link out of a project which is reached through a link', async () => {
    link('repo/app/.promptscript/a.prs', 'outside/a.prs');
    link('via', 'repo/app');

    const { errors } = await resolve('@use ./a', 'via');

    expect(errors).toContain('Link not allowed');
  });

  it('should keep a package which pnpm links inside the repository', async () => {
    write({ 'repo/node_modules/.pnpm/p@1/node_modules/p/a.prs': prs });
    link('repo/app/node_modules/p', 'repo/node_modules/.pnpm/p@1/node_modules/p');

    const { errors } = await resolve('@use ../node_modules/p/a');

    expect(errors).toBe('');
  });

  it('should keep a registry folder which links out of the repository', async () => {
    write({ 'outside/reg/@company/a.prs': prs });
    link('repo/app/registry', 'outside/reg');

    const { errors, output } = await resolve('@use @company/a', 'repo/app', 'repo/app/registry');

    expect(errors).toBe('');
    expect(output).toContain(MARK);
  });

  describe('a registry folder which links out of the repository', () => {
    const registry = 'repo/app/registry';

    beforeEach(() => {
      write({
        'outside/reg/@company/a.prs': prs,
        'outside/reg/shared/a.prs': prs,
        'outside/reg/credentials.md': skill(MARK, 'c'),
        'outside/reg/plain/SKILL.md': skill(MARK),
      });
      link(registry, 'outside/reg');
    });

    it.each([
      ['a file', '@use ../registry/credentials.md'],
      ['a folder', '@use ../registry/plain'],
      ['a file in a folder without @', '@use ../registry/shared/a'],
    ])('should refuse %s outside its namespaces', async (_name, source) => {
      const { errors, output } = await resolve(source, 'repo/app', registry);

      expect(errors).toContain('Link not allowed');
      expect(output).not.toContain(MARK);
    });

    it('should read a namespace', async () => {
      const { errors, output } = await resolve('@use @company/a', 'repo/app', registry);

      expect(errors).toBe('');
      expect(output).toContain(MARK);
    });

    it('should refuse a namespace path which leaves the namespace', async () => {
      const source = '@inherit @company/../credentials.md';

      const { errors, output } = await resolve(source, 'repo/app', registry);

      expect(errors).toContain('outside the namespace');
      expect(output).not.toContain(MARK);
    });

    it('should refuse a link below a namespace which leads out of the folder', async () => {
      link('outside/reg/@company/up.prs', 'outside/a.prs');

      const { errors, output } = await resolve('@use @company/up', 'repo/app', registry);

      expect(errors).not.toBe('');
      expect(output).not.toContain(MARK);
    });
  });

  it('should keep the folders without @ of a registry folder linked inside the repository', async () => {
    write({ 'repo/reg/lib/a.prs': prs });
    link('repo/app/registry', 'repo/reg');

    const { errors } = await resolve('@use ../registry/lib/a', 'repo/app', 'repo/app/registry');

    expect(errors).toBe('');
  });

  it('should refuse a namespace folder which alone links out of the repository', async () => {
    write({ 'repo/app/registry/keep.txt': 'k', 'outside/core/a.prs': prs });
    link('repo/app/registry/@core', 'outside/core');

    const { errors, output } = await resolve('@use @core/a', 'repo/app', 'repo/app/registry');

    expect(errors).not.toBe('');
    expect(output).not.toContain(MARK);
  });

  it.each([
    ['a relative import', '@use ../../../outside/a.md'],
    ['a way through a namespace', '@use @company/../a.md'],
    ['an inherit through a namespace', '@inherit @company/../a.md'],
    ['an inherit of a folder through a namespace', '@inherit @company/../dir'],
    ['an absolute path', `@use ${'/'}etc/hosts`],
  ])(
    'should not read outside a registry path which is outside, through %s',
    async (_name, source) => {
      const { errors, output } = await resolve(source, 'repo/app', 'outside');

      expect(errors).not.toBe('');
      expect(output).not.toContain(MARK);
    }
  );

  it('should refuse a link of the project next to a registry which contains it', async () => {
    link('repo/app/.promptscript/a.prs', 'outside/a.prs');

    const { errors } = await resolve('@use ./a', 'repo/app', 'repo');

    expect(errors).toContain('Link not allowed');
  });

  it.skipIf(!ignoresCase)('should read a project written in other letters', async () => {
    write({ 'repo/app/lib/a.prs': prs });
    link('repo/app/.promptscript/a.prs', 'repo/app/lib/a.prs');

    const { errors } = await resolve('@use ./a', 'repo/APP');

    expect(errors).toBe('');
  });
});
