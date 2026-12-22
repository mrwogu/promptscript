import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';

const directories: string[] = [];
const originalCwd = process.cwd();

const UNIVERSAL = '.agents/skills/alpha/SKILL.md';
const CLAUDE = '.claude/skills/alpha/SKILL.md';
const LOCAL = '.promptscript/skills/alpha/SKILL.md';
const RESOURCE = '.agents/skills/alpha/references/r.md';

const skillFile = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\n---\n\n${text}\n`;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const read = (path: string): Promise<string> => readFile(path, 'utf-8');

/** Project source, with an inline skill when a text is given. */
const project = (text?: string): Promise<void> =>
  write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n' +
      (text ? `@skills { alpha: { description: "Alpha skill" content: """${text}""" } }\n` : '')
  );

/** An empty project without markers, with a target in the universal directory. */
async function createProject(text?: string): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-read-back-'));
  directories.push(directory);
  process.chdir(directory);
  await write(
    'promptscript.yaml',
    "id: t\nsyntax: '1.0.0'\ntargets:\n  - claude\n  - codex\n" +
      'includePromptScriptSkill: false\noutput:\n  markers: none\n' +
      'builds:\n  docs:\n    targets:\n      - claude\n'
  );
  await project(text);
}

async function compile(options: Parameters<typeof compileCommand>[0] = {}): Promise<unknown> {
  process.exitCode = undefined;
  await compileCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

const manifest = (): Promise<string> => read(GENERATED_MANIFEST_FILE);

/** The manifest of a CLI that does not record where a skill came from. */
async function forgetOrigins(): Promise<void> {
  const parsed = JSON.parse(await manifest()) as { files: Record<string, { origin?: string }> };
  for (const entry of Object.values(parsed.files)) delete entry.origin;
  await write(GENERATED_MANIFEST_FILE, `${JSON.stringify(parsed, null, 2)}\n`);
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

describe('a skill written by hand in the universal directory', () => {
  const hand = skillFile('Hand text.');

  async function expectKept(): Promise<void> {
    for (const options of [{}, {}, { target: 'claude' }, { build: 'docs' }, {}]) {
      await compile(options);
      expect(await read(UNIVERSAL)).toBe(hand);
    }
    expect(await read(CLAUDE)).toContain('Hand text.');
  }

  it('stays a source', async () => {
    await createProject();
    await write(UNIVERSAL, hand);

    await expectKept();
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('wins over the content of the project', async () => {
    await createProject('Project text.');
    await write(UNIVERSAL, hand);

    await expectKept();
  });

  it('stays a source with a manifest that records no origin', async () => {
    await createProject();
    await write(UNIVERSAL, hand);
    await compile();
    await forgetOrigins();

    await expectKept();
  });

  it('is kept after a project skill with the same bytes comes and goes', async () => {
    await createProject();
    await write(UNIVERSAL, hand);
    await write(LOCAL, hand);
    await compile();
    await compile();
    await rm('.promptscript/skills', { recursive: true });

    await expectKept();
  });

  it.each([false, true])(
    'stays when its target is removed, with an older manifest: %s',
    async (older) => {
      const withRef = skillFile('Hand text.').replace(
        '\n---\n\n',
        '\nreferences:\n  - references/r.md\n---\n\n'
      );
      await createProject();
      await write(UNIVERSAL, withRef);
      await write(RESOURCE, 'Reference.\n');
      await compile();
      if (older) await forgetOrigins();
      const config = await read('promptscript.yaml');
      await write('promptscript.yaml', config.replace('  - codex\n', ''));

      await compile();
      await compile();

      expect([await read(UNIVERSAL), await read(RESOURCE)]).toEqual([withRef, 'Reference.\n']);
    }
  );

  it('is not overwritten by a project skill of the same name added later', async () => {
    await createProject();
    await write(UNIVERSAL, hand);
    await write(RESOURCE, 'Reference.\n');
    await compile();
    await write(LOCAL, skillFile('Project text.'));
    await write('.promptscript/skills/alpha/references/r.md', 'Project reference.\n');
    const error = vi.mocked(console.error);
    error.mockClear();

    await diffCommand({ check: true });
    expect(error.mock.calls.join('\n')).toContain('--force');
    await compile();
    await compile();

    expect([await read(UNIVERSAL), await read(RESOURCE)]).toEqual([hand, 'Reference.\n']);

    await compile({ force: true });
    expect(await read(UNIVERSAL)).toContain('Project text.');
  });

  it('takes over a generated copy that was edited', async () => {
    await createProject('Old text.');
    await compile();
    await write(UNIVERSAL, hand);
    await compile({ force: true });
    await project();

    await expectKept();
  });

  it.each([RESOURCE, '.agents/skills/alpha/notes.md'])(
    'keeps %s, which was edited in a generated copy',
    async (path) => {
      await createProject();
      await write(
        LOCAL,
        '---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - references/r.md\n---\n\nText.\n'
      );
      await write('.promptscript/skills/alpha/references/r.md', 'Reference.\n');
      await compile();
      await rm('.promptscript/skills', { recursive: true });
      await write(path, 'Mine.\n');

      await compile();
      await compile();

      expect(await read(path)).toBe('Mine.\n');
      expect(existsSync(UNIVERSAL)).toBe(true);
    }
  );
});

describe('a generated copy in the universal directory', () => {
  it('takes an edit of the project skill and goes with it', async () => {
    await createProject('Old text.');
    await compile();
    await project('New text.');

    expect(await compile({ check: true })).toBe(1);
    await compile();

    expect(await read(UNIVERSAL)).toContain('New text.');
    expect(await read(CLAUDE)).toContain('New text.');
    expect(await compile({ check: true })).toBeUndefined();

    await project();
    await compile();

    expect([existsSync(UNIVERSAL), existsSync(CLAUDE)]).toEqual([false, false]);
  });

  it('keeps the manifest stable over repeated, target and build runs', async () => {
    await createProject('Text.');
    await compile();
    const first = await manifest();

    for (const options of [{}, { target: 'claude' }, { target: 'codex' }, {}]) {
      await compile(options);
      expect(await manifest()).toBe(first);
    }
    await compile({ build: 'docs' });
    const withBuild = await manifest();
    await compile({ build: 'docs' });
    expect(await manifest()).toBe(withBuild);
    await compile();

    expect(await manifest()).toBe(first);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('gets its origin from a skill file of the project after an upgrade', async () => {
    await createProject();
    await write(LOCAL, skillFile('Text.'));
    await compile();
    await forgetOrigins();

    await compile();
    await rm('.promptscript/skills', { recursive: true });
    await compile();

    expect([existsSync(UNIVERSAL), existsSync(CLAUDE)]).toEqual([false, false]);
  });

  it('needs one deletion for an inline skill of an older manifest', async () => {
    await createProject('Old text.');
    await compile();
    await forgetOrigins();
    await project('New text.');
    await compile();

    expect(await read(UNIVERSAL)).toContain('Old text.');

    await rm('.agents/skills/alpha', { recursive: true });
    await compile();
    await project('Newest text.');
    await compile();

    expect(await read(UNIVERSAL)).toContain('Newest text.');
  });
});
