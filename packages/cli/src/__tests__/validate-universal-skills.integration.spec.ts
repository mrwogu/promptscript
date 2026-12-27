import { mkdir, mkdtemp, readFile, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Resolver } from '@promptscript/resolver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkCommand } from '../commands/check.js';
import { compileCommand } from '../commands/compile.js';
import { explainCommand } from '../commands/explain.js';
import { inspectCommand } from '../commands/inspect.js';
import { validateCommand } from '../commands/validate.js';
import { LogLevel, setContext } from '../output/console.js';
import { outputRoot, projectResolverOptions } from '../utils/project-config.js';

const PROJECT = `@meta { id: "p" syntax: "1.0.0" }
@identity { """You are a dev.""" }
`;
const BROKEN = '---\nname: demo\ndescription: [\n---\n\nBody\n';
const VALID = '---\nname: demo\ndescription: Universal demo skill\n---\n\nUniversal body\n';

describe('skills of the universal directory', () => {
  let dir: string;
  let originalCwd: string;
  let output: string[];

  const add = async (file: string, content: string): Promise<void> => {
    await mkdir(dirname(join(dir, file)), { recursive: true });
    await writeFile(join(dir, file), content);
  };
  const project = (extra = ''): Promise<void> =>
    add('promptscript.yaml', `id: p\nsyntax: "1.0.0"\ntargets:\n  - claude\n${extra}`);

  beforeEach(async () => {
    originalCwd = process.cwd();
    dir = await mkdtemp(join(tmpdir(), 'prs-universal-'));
    await project();
    await add('.promptscript/project.prs', PROJECT);
    process.chdir(dir);
    process.exitCode = undefined;
    setContext({ logLevel: LogLevel.Normal });
    output = [];
    for (const method of ['log', 'error', 'warn'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        output.push(args.join(' '));
      });
    }
  });

  afterEach(async () => {
    process.chdir(originalCwd);
    process.exitCode = undefined;
    setContext({ logLevel: LogLevel.Normal });
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  const COMMANDS: [string, () => Promise<unknown>][] = [
    ['compile', () => compileCommand({ dryRun: true })],
    ['validate', () => validateCommand({})],
    ['validate --format json', () => validateCommand({ format: 'json' })],
    ['check', () => checkCommand({})],
    ['explain', () => explainCommand('identity', {})],
    ['inspect', () => inspectCommand('demo', {})],
  ];

  describe.each([
    ['.agents', ''],
    ['.shared', 'universalDir: .shared\n'],
  ])('with a broken SKILL.md in %s', (universal, extra) => {
    beforeEach(async () => {
      await project(extra);
      await add(`${universal}/skills/demo/SKILL.md`, BROKEN);
    });

    it.each(COMMANDS)('fails %s', async (_name, run) => {
      await run();

      expect(process.exitCode).toBe(1);
      expect(output.join('\n')).toContain('frontmatter');
    });
  });

  it.each(COMMANDS)('stay out of %s with universalDir: false', async (name, run) => {
    await project('universalDir: false\n');
    await add('.agents/skills/demo/SKILL.md', BROKEN);

    await run();

    expect(output.join('\n')).not.toContain('frontmatter');
    expect(process.exitCode ?? 0).toBe(name === 'inspect' ? 1 : 0);
  });

  it('are shown by inspect', async () => {
    await add('.agents/skills/demo/SKILL.md', VALID);

    await inspectCommand('demo', {});

    expect(output.join('\n')).toContain('Skill: demo');
    expect(process.exitCode ?? 0).toBe(0);
  });

  it('are shown by inspect with a sealed agent which both files have', async () => {
    await add('.agents/skills/demo/SKILL.md', VALID.replace('---\n\n', 'agent: a.b\n---\n\n'));
    await add(
      '.promptscript/project.prs',
      `${PROJECT}@skills { demo: { agent: "a.b" sealed: ["agent"] } }\n`
    );

    await inspectCommand('demo', {});

    expect(output.join('\n')).toMatch(/agent.*a\.b.*\[sealed\]|agent.*\[sealed\].*a\.b/);
  });

  it('do not stop --fix of the entry file when one of them is broken', async () => {
    await add('.agents/skills/demo/SKILL.md', BROKEN);
    await add('.promptscript/project.prs', `${PROJECT}@use ./base\n`);
    await add(
      '.promptscript/base.prs',
      '@meta { id: "base" syntax: "1.1.0" }\n@agents { helper: { description: "Helps" } }\n'
    );

    await validateCommand({ fix: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.1.0"');
    const warned = /The universal directory was not read: .*frontmatter/g;
    expect(output.join('\n').match(warned)).toHaveLength(1);
  });

  it('warn once with the file when two entries share a broken SKILL.md', async () => {
    await project('builds:\n  prod:\n    entry: .promptscript/prod.prs\n');
    await add('.agents/skills/demo/SKILL.md', BROKEN);
    await add('.promptscript/project.prs', PROJECT);
    await add('.promptscript/prod.prs', PROJECT);

    await validateCommand({ fix: true });

    const warned = output.join('\n').match(/The universal directory was not read: .*/g);
    expect(warned).toHaveLength(1);
    expect(warned?.[0]).toContain('SKILL.md');
  });

  it('raise the target of a build entry which is a symlink with --fix', async () => {
    await project('builds:\n  prod:\n    entry: .promptscript/link.prs\n');
    await add('.agents/agents/helper.md', '---\nname: helper\ndescription: Helps\n---\n\nHelp\n');
    await add('.promptscript/real.prs', PROJECT);
    await symlink('real.prs', '.promptscript/link.prs');

    await validateCommand({ fix: true, files: ['.promptscript/real.prs'] });

    expect(await readFile('.promptscript/real.prs', 'utf-8')).toContain('syntax: "1.1.0"');
  });

  it('warn without a file when the failure has none with --fix', async () => {
    await add('.promptscript/project.prs', PROJECT);
    vi.spyOn(Resolver.prototype, 'resolve').mockRejectedValueOnce(new Error('boom'));

    await validateCommand({ fix: true });

    expect(output.join('\n')).toContain('The universal directory was not read: boom');
  });

  it('leave --fix its direct fixes when no resolve works', async () => {
    await add('.agents/skills/demo/SKILL.md', BROKEN);
    await add(
      '.promptscript/project.prs',
      `${PROJECT}@use ./gone\n@agents { helper: { description: "Helps" } }\n`
    );

    await validateCommand({ fix: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.1.0"');
  });

  it('leave --fix the parsed file when the resolver gives no program', async () => {
    await add('.promptscript/project.prs', `${PROJECT}@agents { helper: { description: "H" } }\n`);
    vi.spyOn(Resolver.prototype, 'resolve').mockResolvedValue({
      ast: null,
      canonicalAst: null,
      sources: [],
      dependencies: [],
      errors: [],
      provenance: { version: 1, entry: '', entries: [] },
    });

    await validateCommand({ fix: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.1.0"');
  });

  it('raise the syntax version of a build entry too with --fix', async () => {
    await project('builds:\n  prod:\n    entry: .promptscript/prod.prs\n');
    await add('.agents/agents/helper.md', '---\nname: helper\ndescription: Helps\n---\n\nHelp\n');
    await add('.promptscript/prod.prs', PROJECT);
    await add('.promptscript/fragment.prs', PROJECT);

    await validateCommand({ fix: true, files: ['.promptscript/prod.prs'] });

    expect(await readFile('.promptscript/prod.prs', 'utf-8')).toContain('syntax: "1.1.0"');

    await validateCommand({ fix: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.1.0"');
    expect(await readFile('.promptscript/fragment.prs', 'utf-8')).toContain('syntax: "1.0.0"');
  });

  it('give content to an @extend of them', async () => {
    await add('.agents/skills/demo/SKILL.md', VALID);
    await add(
      '.promptscript/project.prs',
      `${PROJECT}@skills { other: { description: "o" content: "c" } }\n@extend skills { demo: { description: "New" } }\n`
    );

    await validateCommand({ strict: true });

    expect(output.join('\n')).not.toContain('PS049');
    expect(process.exitCode ?? 0).toBe(0);

    await project('universalDir: false\n');
    await validateCommand({ strict: true });

    expect(output.join('\n')).toContain('PS049');
  });

  it('report an agent of them that needs a newer syntax', async () => {
    await add('.agents/agents/helper.md', '---\nname: helper\ndescription: Helps\n---\n\nHelp\n');

    await validateCommand({ strict: true });

    expect(output.join('\n')).toContain('PS018');
    expect(process.exitCode).toBe(1);
  });

  it('raise the syntax version of the entry file only with --fix', async () => {
    await add('.agents/agents/helper.md', '---\nname: helper\ndescription: Helps\n---\n\nHelp\n');
    await add('.promptscript/fragment.prs', PROJECT);

    await validateCommand({ fix: true });

    expect(await readFile('.promptscript/project.prs', 'utf-8')).toContain('syntax: "1.1.0"');
    expect(await readFile('.promptscript/fragment.prs', 'utf-8')).toContain('syntax: "1.0.0"');
  });
});

describe('projectResolverOptions', () => {
  it('reads .agents of the project for a project without a config', () => {
    const options = projectResolverOptions(undefined, {
      projectRoot: '/p',
      registry: { path: './registry' },
      vendorDir: '/p/.promptscript/vendor',
    });

    expect(options).toMatchObject({
      registryPath: resolve('/p/registry'),
      localPath: resolve('/p/.promptscript'),
      skills: { universalDir: '.agents' },
    });
    expect(outputRoot(undefined, '/p')).toBe(resolve('/p'));
  });
});
