import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';

const directories: string[] = [];
const originalCwd = process.cwd();

const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const LOCAL = '.promptscript/skills/alpha';
const REGISTRY = 'registry/@skills/alpha';
const PROJECT = '.promptscript/project.prs';

type Origin = 'local' | 'inline' | 'registry';
type Action = 'edit' | 'remove' | 'move' | 'manifest deleted';

const MARKERS = {
  none: '  markers: none\n',
  static: '  markers: static\n  manifest: true\n',
  timestamp: '  markers: timestamp\n  manifest: true\n',
};

const skillFile = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - references/r.md\n---\n\n${text}\n`;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const read = (path: string): Promise<string> => readFile(path, 'utf-8');

async function skill(directory: string, text: string, resource = 'Reference.'): Promise<void> {
  await write(`${directory}/SKILL.md`, skillFile(text));
  await write(`${directory}/references/r.md`, `${resource}\n`);
}

const project = (skills = ''): Promise<void> =>
  write(PROJECT, `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${skills}`);

const inline = (text: string): string =>
  `@skills { alpha: { description: "Alpha skill" content: """${text}""" } }\n`;

const DECLARED = '@skills { alpha: { description: "Alpha skill" } }\n';

async function createProject(output: string, targets = ['claude', 'codex']): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-sequences-'));
  directories.push(directory);
  process.chdir(directory);
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}` +
      `includePromptScriptSkill: false\nregistry:\n  path: ./registry\noutput:\n${output}`
  );
  await project();
}

async function compile(options: Parameters<typeof compileCommand>[0] = {}): Promise<unknown> {
  process.exitCode = undefined;
  await compileCommand(options);
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

/** Two compiles without --force and a clean --check. */
async function expectSettled(): Promise<void> {
  expect(await compile()).toBeUndefined();
  expect(await compile()).toBeUndefined();
  expect(await compile({ check: true })).toBeUndefined();
}

/** Compile, with --force when the first compile refuses to overwrite. */
async function compileForcing(): Promise<number> {
  if ((await compile()) === undefined) return 0;
  expect(await compile({ force: true })).toBeUndefined();
  return 1;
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

const SOURCES: Record<
  Origin,
  {
    set: (text: string) => Promise<void>;
    remove: () => Promise<void>;
    /** Move the skill to where the user writes it next */
    move: () => Promise<(text: string) => Promise<void>>;
  }
> = {
  local: {
    set: (text) => skill(LOCAL, text),
    remove: () => rm(LOCAL, { recursive: true }),
    move: async () => {
      await rm(UNIVERSAL, { recursive: true });
      await rename(LOCAL, UNIVERSAL);
      return (text) => skill(UNIVERSAL, text);
    },
  },
  inline: {
    set: (text) => project(inline(text)),
    remove: () => project(),
    move: async () => {
      await project();
      await skill(LOCAL, 'First.');
      return (text) => skill(LOCAL, text);
    },
  },
  registry: {
    set: async (text) => {
      await project(DECLARED);
      await skill(REGISTRY, text);
    },
    remove: async () => {
      await project();
      await rm(REGISTRY, { recursive: true });
    },
    move: async () => {
      await rm(UNIVERSAL, { recursive: true });
      await rename(REGISTRY, UNIVERSAL);
      return (text) => skill(UNIVERSAL, text);
    },
  },
};

const CASES = Object.keys(MARKERS).flatMap((mode) =>
  (['local', 'inline', 'registry'] as const).flatMap((origin) =>
    (['edit', 'remove', 'move', 'manifest deleted'] as const).map(
      (action) => [mode as keyof typeof MARKERS, origin, action] as const
    )
  )
);

/**
 * Cases where an edit of the source does not reach the outputs, on main too:
 * without markers a lost manifest makes the copy in the universal directory a
 * source. A declared registry skill is compiled empty on the second run with
 * markers `static` or `timestamp` (#921), so those rows assert no content.
 */
function keepsOldText(mode: keyof typeof MARKERS, origin: Origin, action: Action): boolean {
  if (mode === 'none') return action === 'manifest deleted' && origin !== 'local';
  return origin === 'registry' && action !== 'move';
}

describe('a sequence of compiles', () => {
  it.each(CASES)('markers %s, %s skill, %s', async (mode, origin, action: Action) => {
    await createProject(MARKERS[mode]);
    const source = SOURCES[origin];
    await source.set('First.');
    await expectSettled();

    let edit = source.set;
    let forced = 0;
    if (action === 'remove') {
      await source.remove();
    } else if (action === 'move') {
      edit = await source.move();
    } else {
      if (action === 'manifest deleted') {
        await rm(GENERATED_MANIFEST_FILE);
        forced += await compileForcing();
        await expectSettled();
      }
      await edit('Second.');
    }
    forced += await compileForcing();
    // Only a lost manifest may need --force, and only once.
    expect(forced).toBeLessThanOrEqual(action === 'manifest deleted' ? 1 : 0);
    await expectSettled();

    // Without a marker a copy of another file is kept and becomes the source.
    if (action === 'remove' && mode === 'none' && origin !== 'inline') {
      expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain('First.');
      return;
    }
    if (action === 'remove') {
      for (const directory of [UNIVERSAL, CLAUDE]) {
        expect(existsSync(`${directory}/SKILL.md`), directory).toBe(false);
        expect(existsSync(`${directory}/references/r.md`), directory).toBe(false);
      }
      return;
    }
    for (const text of ['Third.', 'Fourth.']) {
      await edit(text);
      expect(await compile()).toBeUndefined();
      await expectSettled();
      if (keepsOldText(mode, origin, action)) continue;
      expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain(text);
      expect(await read(`${CLAUDE}/SKILL.md`)).toContain(text);
    }
  });
});

describe('files left by a forced overwrite', () => {
  it.each(['inline', 'registry'] as const)(
    'do not turn the %s copy into a source',
    async (origin) => {
      await createProject(MARKERS.none);
      await SOURCES[origin].set('Other.');
      await skill(LOCAL, 'Local.');
      await expectSettled();
      await rm(LOCAL, { recursive: true });

      expect(await compile({ force: true })).toBeUndefined();
      await expectSettled();
      for (const text of ['Changed.', 'Changed again.']) {
        if (origin === 'inline') await project(inline(text));
        else await skill(REGISTRY, text, 'Reference.');
        await expectSettled();
        expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain(text);
        expect(await read(`${CLAUDE}/SKILL.md`)).toContain(text);
      }

      await SOURCES[origin].remove();
      await expectSettled();
      // The inline copy goes with its source, the registry copy is kept.
      expect(existsSync(`${UNIVERSAL}/SKILL.md`)).toBe(origin === 'registry');
      expect(await read(`${UNIVERSAL}/references/r.md`)).toBe('Reference.\n');
    }
  );
});

const bare = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\n---\n\n${text}\n`;

describe('a resource of the user', () => {
  it('is not overwritten after a forced overwrite of its skill', async () => {
    const path = `${UNIVERSAL}/references/r.md`;
    await createProject(MARKERS.none);
    await skill(UNIVERSAL, 'Hand.', 'Mine.');
    await expectSettled();
    await write(`${LOCAL}/SKILL.md`, bare('Local.'));
    expect(await compile({ force: true })).toBeUndefined();
    await expectSettled();

    await skill(LOCAL, 'Local.', 'Project.');

    expect(await compile()).toBe(1);
    expect(await read(path)).toBe('Mine.\n');
    await rm(`${LOCAL}/references`, { recursive: true });
    await write(`${LOCAL}/SKILL.md`, bare('Local.'));
    await expectSettled();
    expect(await read(path)).toBe('Mine.\n');
  });

  it.each([
    ['claude and codex', ['claude', 'codex'], UNIVERSAL],
    ['claude', ['claude'], CLAUDE],
  ])('is not overwritten when it was edited: %s', async (_, targets, directory) => {
    await createProject(MARKERS.none, targets);
    await skill(LOCAL, 'First.');
    await expectSettled();
    const path = `${directory}/references/r.md`;
    await write(path, 'Mine.\n');

    expect(await compile({ check: true })).toBe(1);
    expect(await compile()).toBe(1);
    expect(await read(path)).toBe('Mine.\n');
    expect(await compile({ force: true })).toBeUndefined();
    await expectSettled();
  });
});

describe('a file added to a generated skill directory', () => {
  it('stays there and does not turn the copy into a source', async () => {
    await createProject(MARKERS.none);
    await project(inline('First.'));
    await expectSettled();
    await write(`${UNIVERSAL}/notes.md`, 'Mine.\n');

    await project(inline('Second.'));
    await expectSettled();

    expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Second.');
    expect(existsSync(`${CLAUDE}/notes.md`)).toBe(false);
    await project();
    await expectSettled();
    expect(await read(`${UNIVERSAL}/notes.md`)).toBe('Mine.\n');
  });
});

describe('a deleted manifest', () => {
  it.each([
    ['claude and codex', ['claude', 'codex']],
    ['claude', ['claude']],
  ])('needs --force once for an edited skill: %s', async (_, targets) => {
    await createProject(MARKERS.none, targets);
    await skill(LOCAL, 'First.');
    await expectSettled();
    await rm(GENERATED_MANIFEST_FILE);
    await expectSettled();

    await skill(LOCAL, 'Second.');
    expect(await compile()).toBe(1);
    expect(await compile({ force: true })).toBeUndefined();
    for (const text of ['Third.', 'Fourth.']) {
      await skill(LOCAL, text);
      await expectSettled();
      expect(await read(`${CLAUDE}/SKILL.md`)).toContain(text);
    }
    await rm(LOCAL, { recursive: true });
    await expectSettled();
    // With codex the universal copy stays as the source, so claude keeps its files.
    expect(existsSync(`${CLAUDE}/references/r.md`)).toBe(targets.includes('codex'));
  });
});

describe('a manifest with paths outside the output directory', () => {
  it.each([
    '../../../../SKILL.md',
    String.raw`..\..\..\..\SKILL.md`,
    'a/../../SKILL.md',
    '/SKILL.md',
    'C:SKILL.md',
    String.raw`C:\SKILL.md`,
  ])('ignores %s', async (path) => {
    await createProject(MARKERS.none);
    await skill(LOCAL, 'First.');
    await expectSettled();
    const outside = 'outside.md';
    await write(outside, 'Mine.\n');
    const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
      files: Record<string, unknown>;
    };
    manifest.files[path] = { sha256: 'x', build: 'other', origin: 'copy', source: path };
    await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));

    await compile();

    expect(await read(GENERATED_MANIFEST_FILE)).not.toContain(JSON.stringify(path));
    await expectSettled();
  });
});
