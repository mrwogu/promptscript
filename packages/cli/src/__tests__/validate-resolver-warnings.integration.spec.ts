/** Commands with a real resolver show what `prs compile` warns about. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import chalk from 'chalk';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { checkCommand } from '../commands/check.js';
import { compileCommand } from '../commands/compile.js';
import { createDiffLogger } from '../commands/diff.js';
import { explainCommand } from '../commands/explain.js';
import { validateCommand } from '../commands/validate.js';
import { printResolverWarnings } from '../utils/resolver-warnings.js';

// Color codes would stand between the lines that the specs look for
const colorLevel = chalk.level;
beforeAll(() => {
  chalk.level = 0;
});
afterAll(() => {
  chalk.level = colorLevel;
});

describe('an overlay of a missing target', () => {
  const originalCwd = process.cwd();
  let dir: string;

  beforeEach(async () => {
    process.exitCode = undefined;
    dir = await mkdtemp(join(tmpdir(), 'promptscript-validate-'));
    process.chdir(dir);
    await mkdir('.promptscript');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@identity { """You are a dev.""" }\n' +
        '@extend standards.missing { a: "1" }\n'
    );
    await writeFile('promptscript.yaml', 'id: p\nsyntax: "1.6.0"\ntargets:\n  - claude\n');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(dir, { recursive: true, force: true });
  });

  it('is in the report of validate --strict, which does not fail', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ format: 'json', strict: true });

    const report = JSON.parse(log.mock.calls.flat().join('\n'));
    expect(report.resolverWarnings).toEqual([
      expect.stringContaining('@extend target "standards.missing" not found'),
    ]);
    expect(report.success).toBe(true);
    expect(process.exitCode).toBeUndefined();
  });

  function printed(part = 'standards.missing'): string[] {
    return vi
      .mocked(console.log)
      .mock.calls.flat()
      .map(String)
      .filter((line) => line.includes(part));
  }

  it.each([
    ['validate', () => validateCommand({})],
    ['compile', () => compileCommand({})],
  ])('%s prints a shortcut which @extend turns into a text once', async (_name, run) => {
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@identity { """You are a dev.""" }\n' +
        '@shortcuts { check: { prompt: true content: "Check." } }\n' +
        '@extend shortcuts { check: "Look." }\n'
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await run();

    expect(printed('replaces the fields of shortcut "check" with a text')).toHaveLength(1);
    expect(process.exitCode ?? 0).toBe(0);
  });

  it('is printed once by check, which does not fail', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await checkCommand({});

    expect(printed()).toHaveLength(1);
    expect(process.exitCode ?? 0).toBe(0);
  });

  it('is printed once by validate --fix', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ fix: true });

    expect(printed()).toHaveLength(1);
    expect(process.exitCode).toBeUndefined();
  });

  it('of a used file is printed once, by validate and by validate --fix', async () => {
    // Both commands read the used file on its own first, so `compile` warns about it too
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@use ./overlay\n@identity { """You are a dev.""" }\n'
    );
    await writeFile(
      '.promptscript/overlay.prs',
      '@meta { id: "o" syntax: "1.6.0" }\n@extend standards.missing { a: "1" }\n'
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({});
    const validated = printed().length;
    await validateCommand({ fix: true });

    expect(validated).toBe(1);
    expect(printed()).toHaveLength(2);
  });

  it.each([
    ['validate', () => validateCommand({})],
    ['validate --fix', () => validateCommand({ fix: true })],
    ['check', () => checkCommand({})],
  ])('%s reads skillTargets as compile does', async (_name, run) => {
    await mkdir('.promptscript/lib');
    await writeFile('.promptscript/lib.prs', '@meta { id: "l" syntax: "1.6.0" }\n');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@use ./lib into "packages/one"\n' +
        '@identity { """You are a dev.""" }\n'
    );
    await writeFile(
      'promptscript.yaml',
      'id: p\nsyntax: "1.6.0"\ntargets:\n  - claude\nskillTargets:\n  ./lib: packages/two\n'
    );
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await run();

    expect(log.mock.calls.flat().join('\n')).toContain('overrides skillTargets');
  });

  it.each(['identity', 'missing.path'])(
    'is printed once on stderr by explain of %s',
    async (path) => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

      await explainCommand(path, { format: 'json' });

      const stderr = errors.mock.calls.flat().join('\n');
      expect(stderr.match(/standards\.missing/g)).toHaveLength(1);
      expect(log.mock.calls.flat().join('\n')).not.toContain('overlay will be ignored');
      expect(process.exitCode ?? 0).toBe(path === 'identity' ? 0 : 1);
    }
  );

  it('is printed by explain without the path of the project', async () => {
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@identity { """You are a dev.""" }\n' +
        '@skills { a: { description: "d" content: "c" examples: ["x"] } }\n' +
        '@extend skills.a { examples: { b: { input: "i" output: "o" } } }\n'
    );
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    await explainCommand('identity', {});

    const stderr = errors.mock.calls.flat().join('\n');
    expect(stderr).toContain('replaces the "examples"');
    expect(stderr).not.toContain(dir);
  });

  it.each([false, true])('is printed without control characters (stderr: %s)', (stderr) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});

    printResolverWarnings(['a \u001b[2Jname\u202e\nsecond\u0007 line'], { stderr });

    const printed = (stderr ? errors : log).mock.calls.flat().join('\n');
    expect(printed).toContain('a [2Jname\nsecond line');
    for (const character of ['\u001b', '\u0007', '\u202e']) {
      expect(printed).not.toContain(character);
    }
  });
});

describe('the files of a local skill', () => {
  const originalCwd = process.cwd();
  let dir: string;

  beforeEach(async () => {
    process.exitCode = undefined;
    dir = await mkdtemp(join(tmpdir(), 'promptscript-skill-files-'));
    process.chdir(dir);
    await mkdir('.promptscript/skills/demo/references', { recursive: true });
    await mkdir('.promptscript/skills/demo/scripts');
    await writeFile(
      '.promptscript/project.prs',
      '@meta { id: "p" syntax: "1.6.0" }\n@identity { """You are a dev.""" }\n' +
        '@extend standards.missing { a: "1" }\n'
    );
    await writeFile('promptscript.yaml', 'id: p\nsyntax: "1.6.0"\ntargets:\n  - claude\n');
    await writeFile(
      '.promptscript/skills/demo/SKILL.md',
      '---\nname: demo\ndescription: A demo\n---\n\nRead the notes.\n'
    );
    await writeFile(
      '.promptscript/skills/demo/references/notes.md',
      '# Notes\n\nSee http://docs.example.com/a\n'
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.chdir(originalCwd);
    process.exitCode = undefined;
    await rm(dir, { recursive: true, force: true });
  });

  const NOTE = 'PS010: Line 3 of "references/notes.md" of the skill "demo"';

  it('have their own heading, and validate --strict does not fail', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ strict: true });

    const printed = log.mock.calls.flat().map(String);
    const heading = printed.indexOf('Security notes on skill files (1):');
    expect(printed[heading + 1]).toContain(NOTE);
    expect(printed).toContain('Resolver warnings (1):');
    expect(process.exitCode).toBeUndefined();
  });

  it('are in the JSON report', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ format: 'json', strict: true });

    const report = JSON.parse(log.mock.calls.flat().join('\n'));
    expect(report.resolverWarnings).toContainEqual(expect.stringContaining(NOTE));
    expect(report.success).toBe(true);
  });

  it('fail validate --strict because of a hidden character in a script', async () => {
    await writeFile('.promptscript/skills/demo/scripts/run.sh', 'echo a\u200Bb\n');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    await validateCommand({ format: 'json', strict: true });

    const report = JSON.parse(log.mock.calls.flat().join('\n'));
    expect(report.warnings).toEqual([expect.objectContaining({ ruleId: 'PS014' })]);
    expect(process.exitCode).toBe(1);
  });
});

describe('a resolver warning of the logger of diff and release build', () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([false, true])('has no control characters (machine readable: %s)', (machineReadable) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});

    createDiffLogger(machineReadable).warn?.('a \u001b[2Jname\u202e\nsecond\u0007 line');

    const printed = [log, errors, warned].flatMap((spy) => spy.mock.calls.flat()).join('\n');
    expect(printed).toContain('a [2Jname\nsecond line');
    for (const character of ['\u001b[2J', '\u0007', '\u202e']) {
      expect(printed).not.toContain(character);
    }
  });
});
