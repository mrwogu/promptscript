import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { chmod, rename, rm } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import * as pager from '../output/pager.js';
import { defaultPrompts } from '../services.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const SOURCE = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const KEPT = 'Run prs compile --force to remove';
const REFUSED = 'Cannot overwrite';

const skill = (text: string): string =>
  `---\nname: alpha\ndescription: Alpha skill\n---\n\n${text}\n`;

const project = (rest = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${rest}`
  );

const config = (targets = ['claude', 'codex'], extra = '', output = ''): Promise<void> =>
  write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${targets.map((name) => `  - ${name}\n`).join('')}` +
      `includePromptScriptSkill: false\n${extra}output:\n  markers: none\n  manifest: true\n${output}`
  );

interface SkillRecord {
  sha256: string;
  origin?: string;
  source?: string;
  recovered?: boolean;
}

interface Manifest {
  files: Record<string, SkillRecord>;
}

const manifest = async (): Promise<Manifest> =>
  JSON.parse(await read(GENERATED_MANIFEST_FILE)) as Manifest;

function printed(): string {
  const spies = [console.log, console.warn, console.error].map((spy) => vi.mocked(spy));
  const lines = spies.flatMap((spy) => spy.mock.calls.map((call) => call.join(' ')));
  for (const spy of spies) spy.mockClear();
  return lines.join('\n');
}

interface Setup {
  /** The only target is claude, which has no universal directory then */
  claudeOnly?: boolean;
  resources?: Record<string, string>;
}

async function createProject({ claudeOnly, resources = {} }: Setup = {}): Promise<string> {
  await enterDirectory();
  await (claudeOnly ? config(['claude'], 'universalDir: false\n') : config());
  await project();
  await write(`${SOURCE}/SKILL.md`, skill('Text.'));
  for (const [path, content] of Object.entries(resources)) {
    await write(`${SOURCE}/${path}`, content);
  }
  await expectSettled();
  return claudeOnly ? CLAUDE : UNIVERSAL;
}

/** The user moves the skill over its copy, and a compile sees it. */
async function move(copy: string): Promise<void> {
  await rm(copy, { recursive: true });
  await rename(SOURCE, copy);
  expect(await compile()).toBeUndefined();
  expect(await compile()).toBeUndefined();
  printed();
}

const otherSource = (): Promise<void> => write(`${SOURCE}/SKILL.md`, skill('Other.'));

async function atTerminal(run: () => Promise<void>): Promise<void> {
  vi.spyOn(pager, 'isTTY').mockReturnValue(true);
  const stdinIsTTY = process.stdin.isTTY;
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  try {
    await run();
  } finally {
    Object.defineProperty(process.stdin, 'isTTY', { value: stdinIsTTY, configurable: true });
  }
}

useCompileHooks();

describe('a skill moved over its copy in the folder of the tool', () => {
  it('is recorded as the user file which an earlier release keeps', async () => {
    await move(await createProject({ claudeOnly: true, resources: { 'data/d.txt': 'D\n' } }));

    const { files } = await manifest();
    for (const path of [`${CLAUDE}/SKILL.md`, `${CLAUDE}/data/d.txt`]) {
      expect(files[path], path).toMatchObject({ origin: 'file', recovered: true });
    }
  });

  it('is recorded so also when an earlier release wrote the manifest', async () => {
    const copy = await createProject({ claudeOnly: true, resources: { 'data/d.txt': 'D\n' } });
    // The records of 2.0.2 do not name the source of a file in the folder of a tool
    const old = await manifest();
    for (const entry of Object.values(old.files)) {
      delete entry.origin;
      delete entry.source;
    }
    await write(GENERATED_MANIFEST_FILE, JSON.stringify(old));

    await move(copy);

    const { files } = await manifest();
    for (const path of [`${copy}/SKILL.md`, `${copy}/data/d.txt`]) {
      expect(files[path], path).toMatchObject({ origin: 'file', recovered: true });
    }
  });

  it('is not overwritten by a new source at the old path', async () => {
    const copy = await createProject({ claudeOnly: true });
    await move(copy);
    await otherSource();

    expect(await compile()).toBe(1);

    expect(printed()).toContain(REFUSED);
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
  });

  it.each([
    ['its record', false],
    ['nothing of its record', true],
  ])('keeps its resources without SKILL.md and with %s', async (_, forget) => {
    const copy = await createProject({ claudeOnly: true, resources: { 'data/d.txt': 'D\n' } });
    await move(copy);
    await rm(`${copy}/SKILL.md`);
    if (forget) {
      const { files, ...rest } = await manifest();
      delete files[`${copy}/SKILL.md`];
      await write(GENERATED_MANIFEST_FILE, JSON.stringify({ ...rest, files }));
    }

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain(KEPT);
    expect(await read(`${copy}/data/d.txt`)).toBe('D\n');
  });
});

describe('--force and configured overwrite with a recovered copy', () => {
  it('overwrites it with --force', async () => {
    const copy = await createProject();
    await move(copy);
    await otherSource();

    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Other.'));
  });

  it.each([{}, { dryRun: true }])('keeps it with output.overwrite %j', async (options) => {
    const copy = await createProject();
    await move(copy);
    await otherSource();
    await config(['claude', 'codex'], '', '  overwrite: true\n');

    expect(await compile(options)).toBeUndefined();

    expect(printed()).toContain(
      'dryRun' in options ? 'Would conflict' : `Kept ${UNIVERSAL}/SKILL.md`
    );
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
  });

  it('asks about it also after "all" for another file', async () => {
    await createProject();
    await rm(CLAUDE, { recursive: true });
    await rename(SOURCE, CLAUDE);
    await expectSettled();
    await otherSource();
    const select = vi
      .spyOn(defaultPrompts, 'select')
      .mockImplementation(async ({ message }: { message: string }) =>
        message.includes(CLAUDE) ? 'no' : 'all'
      );

    await atTerminal(async () => {
      expect(await compile()).toBeUndefined();
    });

    expect(select.mock.calls.map(([{ message }]) => message)).toEqual([
      expect.stringContaining(UNIVERSAL),
      expect.stringContaining(CLAUDE),
    ]);
    expect(await read(`${UNIVERSAL}/SKILL.md`)).toBe(skill('Other.'));
    expect(await read(`${CLAUDE}/SKILL.md`)).toBe(skill('Text.'));
  });

  it.skipIf(process.platform === 'win32')('keeps its mode', async () => {
    const script = 'scripts/run.sh';
    const copy = await createProject({ resources: { [script]: 'echo\n' } });
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${script}`, 'echo\n');
    await chmod(`${SOURCE}/${script}`, 0o755);

    await compile();

    expect(statSync(`${copy}/${script}`).mode & 0o111).toBe(0);
  });
});

describe('the state of a recovered copy', () => {
  it('still counts a removed resource after the next compiles', async () => {
    const copy = await createProject({ resources: { 'references/r.md': 'R\n' } });
    await rm(SOURCE, { recursive: true });
    await rm(`${copy}/references/r.md`);
    await expectSettled();

    expect(await compile({ force: true })).toBeUndefined();

    expect(existsSync(`${copy}/SKILL.md`)).toBe(true);
  });

  it('drops the records when the whole folder is gone', async () => {
    const copy = await createProject({ resources: { 'references/r.md': 'R\n' } });
    await rm(SOURCE, { recursive: true });
    await expectSettled();
    await rm(copy, { recursive: true });

    await expectSettled();

    const paths = Object.keys((await manifest()).files);
    expect(paths.filter((path) => path.startsWith(copy))).toEqual([]);
  });

  it('is clean for diff --check and compile --check', async () => {
    await createProject();
    await rm(SOURCE, { recursive: true });
    await project('@extend skills.alpha { description: "Retained" }\n');
    await expectSettled();
    printed();

    await diffCommand({ check: true, pager: false });

    expect(process.exitCode, printed()).toBeUndefined();
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('keeps a file which changed while the question was open', async () => {
    const copy = await createProject();
    await move(copy);
    const path = `${copy}/SKILL.md`;
    const confirm = vi.spyOn(defaultPrompts, 'confirm').mockImplementation(async () => {
      // Another compile writes the file and its record in the meantime
      await write(path, skill('Newer.'));
      const current = await manifest();
      const hash = createHash('sha256').update(skill('Newer.')).digest('hex');
      current.files[path]!.sha256 = hash;
      await write(GENERATED_MANIFEST_FILE, JSON.stringify(current));
      return true;
    });

    await atTerminal(async () => {
      expect(await compile()).toBeUndefined();
    });

    expect(confirm).toHaveBeenCalledOnce();
    expect(await read(path)).toBe(skill('Newer.'));
  });
});
