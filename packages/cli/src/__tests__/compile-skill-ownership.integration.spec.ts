import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

const directories: string[] = [];
const originalCwd = process.cwd();

const SOURCE = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';

const skillFile = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - references/r.md\n---\n\n${text}\n`;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const read = (path: string): Promise<string> => readFile(path, 'utf-8');

async function source(text = 'Text.', resource = 'Reference.'): Promise<void> {
  await write(`${SOURCE}/SKILL.md`, skillFile(text));
  await write(`${SOURCE}/references/r.md`, `${resource}\n`);
}

const project = (skills = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n${skills}`
  );

async function createProject(targets: string[], output = '  markers: none\n'): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-ownership-'));
  directories.push(directory);
  process.chdir(directory);
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}` +
      `includePromptScriptSkill: false\noutput:\n${output}` +
      'builds:\n  docs:\n    output: out\n    targets:\n      - claude\n'
  );
  await project();
  await source();
}

async function compile(options: Parameters<typeof compileCommand>[0] = {}): Promise<unknown> {
  process.exitCode = undefined;
  await compileCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

async function configure(from: string, to: string): Promise<void> {
  await write('promptscript.yaml', (await read('promptscript.yaml')).replace(from, to));
}

async function moveSource(target: string): Promise<void> {
  await rm(target, { recursive: true });
  await rename(SOURCE, target);
}

async function kept(directory: string): Promise<string> {
  const skill = await read(`${directory}/SKILL.md`);
  return skill + (await read(`${directory}/references/r.md`));
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
  process.chdir(originalCwd);
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

describe('an edited resource of a generated skill', () => {
  it.each([
    ['markers: none', '  markers: none\n'],
    ['static with a manifest', '  markers: static\n  manifest: true\n'],
  ])('is not overwritten without --force: %s', async (_, output) => {
    await createProject(['claude', 'codex'], output);
    await compile();
    const path = `${UNIVERSAL}/references/r.md`;
    await write(path, 'Mine.\n');

    expect(await compile({ check: true })).toBe(1);
    const error = vi.mocked(console.error);
    error.mockClear();
    await diffCommand({ check: true, pager: false });
    expect(error.mock.calls.join('\n')).toContain('--force');
    expect(await compile()).toBe(1);
    expect(await read(path)).toBe('Mine.\n');

    expect(await compile({ force: true })).toBeUndefined();
    expect(await read(path)).toContain('Reference.');
  });

  it.each([
    ['markers: none', '  markers: none\n'],
    ['timestamp', '  markers: timestamp\n'],
  ])('follows its source when nobody edited it: %s', async (_, output) => {
    await createProject(['claude', 'codex'], output);
    await compile();
    await source('Text.', 'New reference.');

    expect(await compile()).toBeUndefined();
    expect(await read(`${UNIVERSAL}/references/r.md`)).toContain('New reference.');
  });

  it('follows its source after the markers change to none', async () => {
    await createProject(['claude', 'codex'], '  markers: static\n');
    await compile();
    await configure('markers: static', 'markers: none');
    await source('Text.', 'New reference.');

    expect(await compile()).toBeUndefined();
    expect(await read(`${UNIVERSAL}/references/r.md`)).toContain('New reference.');
  });
});

describe('a skill source moved over its copy', () => {
  it('stays in the universal directory when that is turned off in the same step', async () => {
    await createProject(['claude', 'codex']);
    await compile();
    await moveSource(UNIVERSAL);
    await configure('output:\n', 'universalDir: false\noutput:\n');

    const warn = vi.mocked(console.warn);
    const log = vi.mocked(console.log);

    await compile();
    await compile();

    expect(await kept(UNIVERSAL)).toContain('Reference.');
    expect([...warn.mock.calls, ...log.mock.calls].join('\n')).toContain(`Delete ${UNIVERSAL}`);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('keeps the removal of a marked copy when the universal directory is turned off', async () => {
    await createProject(['claude', 'codex'], '  markers: static\n  manifest: true\n');
    await compile();
    await rm(SOURCE, { recursive: true });
    await configure('output:\n', 'universalDir: false\noutput:\n');

    await compile();

    expect(existsSync(`${UNIVERSAL}/SKILL.md`)).toBe(false);
  });

  it('still loses the copy of a target that was removed', async () => {
    await createProject(['claude', 'codex']);
    await compile();
    await configure('  - claude\n', '');

    await compile();

    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(false);
  });

  it('still loses the copies of a removed skill written in .prs', async () => {
    await createProject(['claude']);
    await rm(SOURCE, { recursive: true });
    await project('@skills { alpha: { description: "Alpha skill" content: """Inline.""" } }\n');
    await compile();
    await project();

    await compile();

    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(false);
  });
});

describe('a build with its own output directory', () => {
  it('does not read the generated copy of the project', async () => {
    await createProject(['claude', 'codex']);
    await compile();
    await rm(SOURCE, { recursive: true });
    await project('@skills { alpha: { description: "Alpha skill" content: """New inline.""" } }\n');

    await compile({ build: 'docs' });

    expect(await read(`out/${CLAUDE}/SKILL.md`)).toContain('New inline.');
  });
});
