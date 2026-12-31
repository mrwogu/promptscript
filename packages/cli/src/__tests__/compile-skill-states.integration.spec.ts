import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  compileForcing,
  enterDirectory,
  expectSettled,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const LOCAL = '.promptscript/skills/alpha';

type Mode = 'none' | 'static' | 'timestamp';
/** How the project stands with the manifest when the action starts */
type State = 'on' | 'off' | 'leftover' | 'lost' | 'turned on later';
type Action = 'edit SKILL.md' | 'edit a resource' | 'remove the skill' | 'user files';

async function configure(targets: string[], mode: Mode, manifest: boolean): Promise<void> {
  const list = targets.map((name) => `  - ${name}\n`).join('');
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}includePromptScriptSkill: false\n` +
      `output:\n  markers: ${mode}\n  manifest: ${manifest}\n`
  );
}

async function createProject(targets: string[], mode: Mode, manifest: boolean): Promise<void> {
  await enterDirectory();
  await configure(targets, mode, manifest);
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n'
  );
  await write(`${LOCAL}/SKILL.md`, skillFile('First.'));
  await write(`${LOCAL}/references/r.md`, 'Reference.\n');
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

useCompileHooks();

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
async function editThrice(file: string, { mode, state, copies }: Case): Promise<void> {
  let forced = 0;
  for (const text of ['Second.', 'Third.', 'Fourth.']) {
    await write(`${LOCAL}/${file}`, file === 'SKILL.md' ? skillFile(text) : `${text}\n`);
    forced += await compileForcing();
    await expectSettled();
    for (const copy of copies) expect(await read(`${copy}/${file}`)).toContain(text);
  }
  // Without markers a lost manifest proves nothing, so --force is needed once.
  expect(forced).toBe(mode === 'none' && state === 'lost' ? 1 : 0);
}

const ACTIONS: Record<Action, (current: Case) => Promise<void>> = {
  'edit SKILL.md': (current) => editThrice('SKILL.md', current),
  'edit a resource': (current) => editThrice('references/r.md', current),
  'remove the skill': async ({ mode, state, copies, kept }) => {
    await rm(LOCAL, { recursive: true });
    if (mode === 'none' && state !== 'lost') {
      expect(await compile({ force: true })).toBeUndefined();
    }
    await expectSettled();
    // Without a manifest nothing is removed. Without markers a lost manifest proves nothing.
    const stays = kept || (mode === 'none' && state === 'lost');
    for (const path of copies.flatMap((copy) => [`${copy}/SKILL.md`, `${copy}/references/r.md`])) {
      expect(existsSync(path), path).toBe(stays);
    }
  },
  'user files': async ({ kept }) => {
    const own = `${CLAUDE}/mine.md`;
    const edited = `${CLAUDE}/references/r.md`;
    await write(own, 'Mine.\n');
    await write(edited, 'Mine.\n');
    // Without a manifest a resource next to its skill file is replaced, as before.
    if (kept) {
      expect(await compile()).toBeUndefined();
      expect(await read(edited)).toContain('Reference.');
    } else {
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

  it.each(['static', 'none', 'timestamp'] as const)(
    'passes --check before a compile: markers %s',
    async (mode) => {
      await createProject(['claude'], mode, true);
      await expectSettled();
      const files = [`${CLAUDE}/SKILL.md`, `${CLAUDE}/references/r.md`, 'CLAUDE.md'];
      for (const path of [...files, GENERATED_MANIFEST_FILE]) {
        await write(path, (await read(path)).replaceAll('\n', '\r\n'));
      }

      expect(await compile({ check: true })).toBeUndefined();

      await write(files[1]!, (await read(files[1]!)).replace('Reference.', 'Edited.'));
      expect(await compile({ check: true })).toBe(1);
    }
  );

  it.each(['static', 'none'] as const)(
    'passes --check when Git stored a CRLF resource with LF: markers %s',
    async (mode) => {
      await createProject(['claude'], mode, true);
      await write(`${LOCAL}/references/r.md`, 'First.\r\nSecond.\r\n');
      await expectSettled();
      const path = `${CLAUDE}/references/r.md`;
      expect(await read(path)).toContain('\r\n');
      await write(path, (await read(path)).replaceAll('\r\n', '\n'));

      expect(await compile({ check: true })).toBeUndefined();
    }
  );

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

/** Project source, with an inline skill when a text is given. */
const inline = (text: string): Promise<void> => {
  const skills = `@skills { alpha: { description: "Alpha skill" content: """${text}""" } }\n`;
  return write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${text ? skills : ''}`
  );
};

const BOTH = ['claude', 'codex'];

async function start(mode: Mode, targets = BOTH): Promise<void> {
  await createProject(targets, mode, true);
  await expectSettled();
}

describe.each(['none', 'static'] as const)('a skill with markers %s', (mode) => {
  it.each(['SKILL.md', 'references/r.md'])('keeps %s of the user in .agents', async (file) => {
    await start(mode);
    const path = `${UNIVERSAL}/${file}`;
    await write(path, file === 'SKILL.md' ? skillFile('Mine.') : 'Mine.\n');

    await compile();
    await compile();

    expect(await read(path)).toContain('Mine.');
  });

  it('moves from inline to a local file and back without --force twice', async () => {
    await createProject(BOTH, mode, true);
    await rm(LOCAL, { recursive: true });
    await inline('Inline.');
    await expectSettled();

    await inline('');
    await write(`${LOCAL}/SKILL.md`, skillFile('Local.'));
    await write(`${LOCAL}/references/r.md`, 'Reference.\n');
    expect(await compileForcing()).toBe(0);
    await expectSettled();
    expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Local.');

    await rm(LOCAL, { recursive: true });
    await inline('Inline again.');
    expect(await compileForcing()).toBe(mode === 'none' ? 1 : 0);
    await expectSettled();
    expect(await read(`${CLAUDE}/SKILL.md`)).toContain('Inline again.');
    expect(existsSync(`${CLAUDE}/references/r.md`)).toBe(false);
    // Without a marker the old copy can be a moved source, so its files stay.
    expect(existsSync(`${UNIVERSAL}/references/r.md`)).toBe(mode === 'none');
    await inline('Inline once more.');
    await expectSettled();
    expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain('Inline once more.');
  });

  it('names the directory of the old copy it leaves files in', async () => {
    await start(mode);
    await rm(LOCAL, { recursive: true });
    await inline('Inline.');
    const warn = vi.mocked(console.warn);
    const log = vi.mocked(console.log);

    await compileForcing();

    const output = [...warn.mock.calls, ...log.mock.calls].join('\n');
    expect(output.includes(`Kept ${process.cwd()}/${UNIVERSAL}: `)).toBe(mode === 'none');
  });

  it('removes one of two skills and keeps the other', async () => {
    await createProject(BOTH, mode, true);
    const other = '.promptscript/skills/beta';
    await write(`${other}/SKILL.md`, skillFile('Beta.').replace('alpha', 'beta'));
    await write(`${other}/references/r.md`, 'Beta reference.\n');
    await expectSettled();

    await rm(LOCAL, { recursive: true });
    if (mode === 'none') expect(await compile({ force: true })).toBeUndefined();
    await expectSettled();

    expect(await read('.claude/skills/beta/references/r.md')).toContain('Beta reference.');
    expect(await read('.agents/skills/beta/SKILL.md')).toContain('Beta.');
    for (const copy of [CLAUDE, UNIVERSAL]) expect(existsSync(copy), copy).toBe(false);
  });

  it('keeps working with a manifest that records no origin', async () => {
    await start(mode);
    const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
      files: Record<string, { origin?: string; source?: string }>;
    };
    for (const entry of Object.values(manifest.files)) {
      delete entry.origin;
      delete entry.source;
    }
    await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));

    for (const text of ['Second.', 'Third.']) {
      await write(`${LOCAL}/SKILL.md`, skillFile(text));
      await write(`${LOCAL}/references/r.md`, `${text}\n`);
      expect(await compileForcing()).toBe(0);
      await expectSettled();
      expect(await read(`${CLAUDE}/SKILL.md`)).toContain(text);
      expect(await read(`${UNIVERSAL}/references/r.md`)).toContain(text);
    }
  });

  it('follows a renamed resource', async () => {
    await start(mode, ['claude']);
    await rm(`${LOCAL}/references/r.md`);
    await write(`${LOCAL}/references/s.md`, 'Renamed.\n');
    await write(`${LOCAL}/SKILL.md`, skillFile('First.').replace('r.md', 's.md'));

    expect(await compileForcing()).toBe(0);
    await expectSettled();

    expect(existsSync(`${CLAUDE}/references/r.md`)).toBe(false);
    expect(await read(`${CLAUDE}/references/s.md`)).toContain('Renamed.');
  });

  it('compiles one target without --force', async () => {
    await start(mode);
    for (const text of ['Second.', 'Third.']) {
      await write(`${LOCAL}/references/r.md`, `${text}\n`);
      expect(await compile({ target: 'claude' })).toBeUndefined();
      expect(await read(`${CLAUDE}/references/r.md`)).toContain(text);
    }
    await expectSettled();
    expect(await read(`${UNIVERSAL}/references/r.md`)).toContain('Third.');
  });

  it('builds into its own output directory without --force', async () => {
    await start(mode);
    const builds = 'builds:\n  docs:\n    output: out\n    targets:\n      - claude\n';
    await write('promptscript.yaml', `${await read('promptscript.yaml')}${builds}`);
    for (const text of ['Second.', 'Third.', 'Fourth.']) {
      await write(`${LOCAL}/references/r.md`, `${text}\n`);
      expect(await compile({ build: 'docs' })).toBeUndefined();
      expect(await read(`out/${CLAUDE}/references/r.md`)).toContain(text);
    }
    await expectSettled();
  });

  it('removes a removed skill without a warning after a checkout with CRLF', async () => {
    await start(mode, ['claude']);
    const files = [`${CLAUDE}/SKILL.md`, `${CLAUDE}/references/r.md`];
    for (const path of files) await write(path, (await read(path)).replaceAll('\n', '\r\n'));
    await rm(LOCAL, { recursive: true });

    expect(await compile({ force: mode === 'none' })).toBeUndefined();

    for (const path of files) expect(existsSync(path), path).toBe(false);
    const output = [...vi.mocked(console.warn).mock.calls, ...vi.mocked(console.log).mock.calls];
    expect(output.join('\n')).not.toContain('Kept stale generated file');
  });
});
