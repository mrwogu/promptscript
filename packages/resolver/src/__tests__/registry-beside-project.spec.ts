import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Resolver } from '../resolver.js';

const META = '@meta { id: "t" syntax: "1.6.0" }';
const OWN = 'PROJECT-FILE';
const skill = (body: string, extra = ''): string =>
  `---\nname: s\ndescription: d\n${extra}---\n${body}\n`;

const probe = mkdtempSync(join(tmpdir(), 'prs-Case-'));
const ignoresCase = existsSync(probe.replace('prs-Case-', 'prs-case-'));
rmSync(probe, { recursive: true });

describe('a registry folder beside the project in one checkout', () => {
  let repo: string;

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'prs-beside-'));
    write({
      '.git/HEAD': 'x',
      'app/own.prs': `${META}\n@context { own: "${OWN}" }`,
      'app/skill/SKILL.md': skill(OWN),
      'app/folder/x/SKILL.md': skill(OWN),
      'shared/a.prs': `${META}\n@context { a: "SHARED" }`,
      'registry/@core/keep.txt': 'k',
    });
  });
  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  function write(files: Record<string, string>): void {
    for (const [name, content] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, name)), { recursive: true });
      writeFileSync(join(repo, name), content);
    }
  }

  function link(name: string, target: string): void {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    symlinkSync(target, join(repo, name));
  }

  async function resolve(
    source: string,
    { registry = 'registry', project = 'app' } = {}
  ): Promise<{ errors: string; output: string }> {
    write({ 'app/project.prs': `${META}\n${source}\n` });
    const resolver = new Resolver({
      registryPath: join(repo, registry),
      localPath: join(repo, project),
      projectRoot: join(repo, project),
      cacheDir: join(repo, 'cache'),
    });
    try {
      const result = await resolver.resolve(join(repo, project, 'project.prs'));
      return {
        errors: result.errors.map((error) => error.message).join('\n'),
        output: JSON.stringify(result.canonicalAst),
      };
    } catch (error) {
      return { errors: String(error), output: '' };
    }
  }

  async function expectRefused(source: string, project?: string): Promise<void> {
    const { errors, output } = await resolve(source, project ? { project } : {});

    expect(errors).not.toBe('');
    expect(output).not.toContain(OWN);
  }

  it.each([
    ['a relative import of a registry file', '@use @core/a'],
    ['an import by namespace in a registry file', '@use @core/b'],
    ['an import by namespace in the project', '@use @core/link'],
  ])('should not read a file of the project through %s', async (_name, source) => {
    write({
      'registry/@core/a.prs': `${META}\n@use ./link`,
      'registry/@core/b.prs': `${META}\n@use @core/link`,
    });
    link('registry/@core/link.prs', '../../app/own.prs');

    await expectRefused(source);
  });

  it.each([
    ['a linked skill file', 'registry/@skills/s/SKILL.md', '../../../app/skill/SKILL.md'],
    ['a linked skill folder', 'registry/@skills/s', '../../app/skill'],
  ])('should not read a skill of the project through %s', async (_name, name, target) => {
    link(name, target);

    await expectRefused('@skills { s: {} }');
  });

  it.each([
    [
      'a linked skill file in the folder',
      'registry/@core/dir/x/SKILL.md',
      '../../../../app/skill/SKILL.md',
      '@core/dir',
    ],
    ['a linked parent folder', 'registry/@core/up', '../../app', '@core/up/folder'],
    ['a linked markdown file', 'registry/@core/s.md', '../../app/skill/SKILL.md', '@core/s.md'],
  ])('should not list or read the project through %s', async (_name, name, target, path) => {
    link(name, target);

    await expectRefused(`@use ${path}`);
  });

  it.each(['references', 'scripts'])(
    'should not read %s of a registry skill from the project',
    async (field) => {
      write({
        'registry/@skills/s/SKILL.md': skill('BODY', `${field}:\n  - up/own.prs\n`),
      });
      link('registry/@skills/s/up', '../../../app');

      await expectRefused('@skills { s: {} }');
    }
  );

  it('should not take resources of a registry skill from the project', async () => {
    write({ 'registry/@skills/s/SKILL.md': skill('BODY') });
    link('registry/@skills/s/own.prs', '../../../app/own.prs');
    link('registry/@skills/s/up', '../../../app');

    const { errors, output } = await resolve('@skills { s: {} }');

    expect(errors).toBe('');
    expect(output).toContain('BODY');
    expect(output).not.toContain(OWN);
  });

  it('should read a shared folder of the checkout', async () => {
    link('registry/@core/a.prs', '../../shared/a.prs');

    const { errors, output } = await resolve('@use @core/a');

    expect(errors).toBe('');
    expect(output).toContain('SHARED');
  });

  it('should read the project from a registry folder which contains it', async () => {
    link('@core/link.prs', '../app/own.prs');

    const { errors, output } = await resolve('@use @core/link', { registry: '.' });

    expect(errors).toBe('');
    expect(output).toContain(OWN);
  });

  it('should read a shared folder of a checkout inside the project', async () => {
    write({
      'app/vendor/.git/HEAD': 'x',
      'app/vendor/shared/a.prs': `${META}\n@context { a: "SHARED" }`,
    });
    link('app/vendor/registry/@core/a.prs', '../../shared/a.prs');

    const { errors, output } = await resolve('@use @core/a', { registry: 'app/vendor/registry' });

    expect(errors).toBe('');
    expect(output).toContain('SHARED');
  });

  it('should not read a project which is reached through a link', async () => {
    link('registry/@core/link.prs', '../../app/own.prs');
    link('via', 'app');

    await expectRefused('@use @core/link', 'via');
  });

  it.skipIf(!ignoresCase)('should not read a project written in other letters', async () => {
    link('registry/@core/link.prs', '../../app/own.prs');
    link('registry/@core/other.prs', '../../APP/own.prs');

    await expectRefused('@use @core/link', 'APP');
    await expectRefused('@use @core/other');
  });
});
