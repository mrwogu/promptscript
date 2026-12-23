import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';

const directories: string[] = [];
const originalCwd = process.cwd();

const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const LOCAL = '.promptscript/skills/alpha';

type Mode = 'none' | 'static' | 'timestamp';
/** How the project stands with the manifest when the action starts */
type State = 'on' | 'off' | 'leftover' | 'lost' | 'turned on later';
type Action = 'edit SKILL.md' | 'edit a resource' | 'remove the skill' | 'user files';

const skillFile = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - references/r.md\n---\n\n${text}\n`;

async function write(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

const read = (path: string): Promise<string> => readFile(path, 'utf-8');

async function configure(targets: string[], mode: Mode, manifest: boolean): Promise<void> {
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}includePromptScriptSkill: false\n` +
      `output:\n  markers: ${mode}\n${manifest ? '  manifest: true\n' : ''}`
  );
}

async function createProject(targets: string[], mode: Mode, manifest: boolean): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'promptscript-states-'));
  directories.push(directory);
  process.chdir(directory);
  await configure(targets, mode, manifest);
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n'
  );
  await write(`${LOCAL}/SKILL.md`, skillFile('First.'));
  await write(`${LOCAL}/references/r.md`, 'Reference.\n');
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

/** Compile, with --force when the first compile refuses. Returns how often it was needed. */
async function compileForcing(): Promise<number> {
  if ((await compile()) === undefined) return 0;
  expect(await compile({ force: true })).toBeUndefined();
  return 1;
}

/** Bring a new project into the state, without --force. */
async function enter(targets: string[], mode: Mode, state: State): Promise<void> {
  if (state === 'leftover') {
    await createProject(targets, 'none', false);
    await expectSettled();
    await configure(targets, mode, false);
  } else if (state === 'turned on later') {
    // Markers none always has a manifest, so it is turned on by the switch to it.
    await createProject(targets, mode === 'none' ? 'static' : mode, false);
    await expectSettled();
    await configure(targets, mode, true);
  } else {
    await createProject(targets, mode, state !== 'off');
  }
  await expectSettled();
  if (state === 'lost') {
    await rm(GENERATED_MANIFEST_FILE);
    await expectSettled();
  }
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

const STATES: Record<Mode, State[]> = {
  none: ['on', 'lost', 'turned on later'],
  static: ['on', 'off', 'leftover', 'lost', 'turned on later'],
  timestamp: ['on', 'off', 'leftover', 'lost', 'turned on later'],
};

interface Case {
  mode: Mode;
  state: State;
  targets: string[];
  /** Directories the skill is written to */
  copies: string[];
  /** Whether this run keeps no manifest, so nothing is removed or protected by it */
  kept: boolean;
}

/** Three edits of one source file, each reaching every copy. */
async function editThrice(file: string, { state, copies }: Case): Promise<void> {
  let forced = 0;
  for (const text of ['Second.', 'Third.', 'Fourth.']) {
    await write(`${LOCAL}/${file}`, file === 'SKILL.md' ? skillFile(text) : `${text}\n`);
    forced += await compileForcing();
    await expectSettled();
    for (const copy of copies) expect(await read(`${copy}/${file}`)).toContain(text);
  }
  // Only a lost manifest may need --force, and only once.
  expect(forced).toBeLessThanOrEqual(state === 'lost' ? 1 : 0);
}

const ACTIONS: Record<Action, (current: Case) => Promise<void>> = {
  'edit SKILL.md': (current) => editThrice('SKILL.md', current),
  'edit a resource': (current) => editThrice('references/r.md', current),
  'remove the skill': async ({ mode, state, targets, copies, kept }) => {
    await rm(LOCAL, { recursive: true });
    await expectSettled();
    // Without a manifest nothing is removed. Without markers the universal copy
    // becomes the source, and a lost manifest proves nothing.
    if (kept || (mode === 'none' && (state === 'lost' || targets.length > 1))) return;
    for (const path of copies.flatMap((copy) => [`${copy}/SKILL.md`, `${copy}/references/r.md`])) {
      expect(existsSync(path), path).toBe(false);
    }
  },
  'user files': async ({ kept }) => {
    const own = `${CLAUDE}/mine.md`;
    const edited = `${CLAUDE}/references/r.md`;
    await write(own, 'Mine.\n');
    await write(edited, 'Mine.\n');
    // Without a manifest a resource next to its skill file is replaced, as before.
    if (!kept) {
      expect(await compile()).toBe(1);
      expect(await read(edited)).toBe('Mine.\n');
    }
    await rm(LOCAL, { recursive: true });
    await compile();
    await compile();
    expect(await read(own)).toBe('Mine.\n');
    if (!kept) expect(await read(edited)).toBe('Mine.\n');
  },
};

const CASES = (Object.keys(STATES) as Mode[]).flatMap((mode) =>
  STATES[mode].flatMap((state) =>
    (Object.keys(ACTIONS) as Action[]).flatMap((action) =>
      [['claude'], ['claude', 'codex']].map(
        (targets) => [mode, state, action, targets.join(' + '), targets] as const
      )
    )
  )
);

describe('a skill in every state of the manifest', () => {
  it.each(CASES)('markers %s, manifest %s, %s, %s', async (mode, state, action, _, targets) => {
    await enter([...targets], mode, state);

    await ACTIONS[action]({
      mode,
      state,
      targets: [...targets],
      copies: targets.length === 1 ? [CLAUDE] : [CLAUDE, UNIVERSAL],
      kept: state === 'off' || state === 'leftover',
    });
  });
});

describe('a clone with CRLF line endings', () => {
  it.each(['static', 'none'] as const)('needs no --force: markers %s', async (mode) => {
    await createProject(['claude', 'codex'], mode, true);
    await expectSettled();
    const files = [CLAUDE, UNIVERSAL, LOCAL].flatMap((directory) => [
      `${directory}/SKILL.md`,
      `${directory}/references/r.md`,
    ]);
    for (const path of [...files, GENERATED_MANIFEST_FILE]) {
      await write(path, (await read(path)).replaceAll('\n', '\r\n'));
    }

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect(await compile({ check: true })).toBeUndefined();

    await write(`${LOCAL}/references/r.md`, 'Second.\r\n');
    await expectSettled();
    expect(await read(`${CLAUDE}/references/r.md`)).toContain('Second.');
  });

  it('updates a resource of which only the copy has CRLF', async () => {
    await createProject(['claude'], 'static', true);
    await expectSettled();
    const path = `${CLAUDE}/references/r.md`;
    await write(path, (await read(path)).replaceAll('\n', '\r\n'));

    await write(`${LOCAL}/references/r.md`, 'Second.\n');

    expect(await compile()).toBeUndefined();
    expect(await read(path)).toContain('Second.\n');
  });
});
