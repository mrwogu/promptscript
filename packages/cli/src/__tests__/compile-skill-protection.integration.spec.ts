import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import { chmod, rename, rm, symlink } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import * as pager from '../output/pager.js';
import { defaultPrompts } from '../services.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  expectSettled,
  forgetOrigins,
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

  it.each(['json', 'text'] as const)(
    'is shown by diff --check as a file of the user, %s',
    async (format) => {
      const copy = await createProject();
      await move(copy);
      await otherSource();
      await config(['claude', 'codex'], '', '  overwrite: true\n');
      expect(await compile()).toBeUndefined();
      printed();

      await diffCommand({ check: true, pager: false, format });

      expect(process.exitCode).toBe(1);
      // The report is the first thing on stdout, the hints go to stderr
      const report = String(vi.mocked(console.log).mock.calls[0]?.[0]);
      if (format === 'text') {
        expect(printed()).toContain('--force');
        return;
      }
      const { changes } = JSON.parse(report) as {
        changes: { path: string; kind: string }[];
      };
      const recovered = changes.filter(({ path }) => path.startsWith(`${copy}/`));
      expect(recovered.map(({ kind }) => kind)).toEqual(['user-owned']);
    }
  );

  it.each(['', '  overwrite: true\n'])(
    'is a file of the user in diff also with a marker, %j',
    async (output) => {
      const copy = await createProject();
      await move(copy);
      await otherSource();
      const marker = '---\n# promptscript-generated: static | source: x\n';
      await write(`${copy}/SKILL.md`, skill('Text.').replace('---\n', marker));
      await config(['claude', 'codex'], '', output);
      // compile --check counts it too, also with output.overwrite
      expect(await compile({ check: true })).toBe(1);
      printed();

      await diffCommand({ check: true, pager: false, format: 'json' });

      const { changes } = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
        changes: { path: string; kind: string; ownership: string }[];
      };
      expect(changes.find(({ path }) => path === `${copy}/SKILL.md`)).toMatchObject({
        kind: 'user-owned',
        ownership: 'user',
      });
    }
  );

  const json = (value: object): string => `${JSON.stringify(value, null, 2)}\n`;
  const hooks = { Stop: [{ hooks: [{ type: 'command', command: 'theirs' }] }] };

  it.each<[string, string, string]>([
    ['.claude/settings.json', json({ model: 'mine' }), json({ model: 'theirs' })],
    ['.cursor/hooks.json', json({ hooks: {}, keep: 'mine' }), json({ hooks })],
    ['.codex/config.toml', 'max_threads = 4\nmodel = "mine"\n', '[agents]\nmax_threads = 4\n'],
  ])('merges nothing into a recovered %s', async (path, mine, theirs) => {
    const copy = await createProject({ claudeOnly: true, resources: { [path]: mine } });
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${path}`, theirs);
    const file = `${copy}/${path}`;

    expect(await compile({ check: true })).toBe(1);
    printed();
    await diffCommand({ check: true, pager: false, format: 'json' });
    const { changes } = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
      changes: { path: string; kind: string }[];
    };
    expect(changes.find((change) => change.path === file)?.kind).toBe('user-owned');
    expect(await compile()).toBe(1);
    expect(await read(file)).toBe(mine);

    await config(['claude'], 'universalDir: false\n', '  overwrite: true\n');
    expect(await compile()).toBeUndefined();
    expect(await read(file)).toBe(mine);
  });

  const OVERWRITE = '  overwrite: true\n';

  /** Compile three times, each check says the same and the file of the user stays. */
  async function staysRecovered(copy: string, file: string, mine: string, output: string) {
    await config(['claude'], 'universalDir: false\n', output);
    for (let turn = 0; turn < 3; turn++) {
      expect(await compile()).toBe(output === '' ? 1 : undefined);
      expect(await compile({ check: true })).toBe(1);
      await diffCommand({ check: true, pager: false });
      expect(process.exitCode).toBe(1);
      process.exitCode = undefined;
      expect(await read(`${copy}/${file}`)).toBe(mine);
      expect((await manifest()).files[`${copy}/SKILL.md`]?.recovered).toBe(true);
    }
  }

  it.each(
    ['.claude/settings.json', 'data/d.txt'].flatMap((file) =>
      ['', OVERWRITE].map((output): [string, string] => [file, output])
    )
  )('keeps the whole folder recovered while %s differs, %j', async (file, output) => {
    const mine = json({ model: 'mine' });
    const theirs = json({ model: 'theirs' });
    const copy = await createProject({ claudeOnly: true, resources: { [file]: mine } });
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${file}`, theirs);

    await staysRecovered(copy, file, mine, output);

    // With all files equal to the source the folder is a normal one again
    await write(`${SOURCE}/${file}`, mine);
    expect(await compile()).toBeUndefined();
    expect((await manifest()).files[`${copy}/SKILL.md`]?.recovered).toBeUndefined();
  });

  it.each(
    ['.codex/config.toml', 'data/n.txt'].flatMap((file) =>
      ['', OVERWRITE].map((output): [string, string] => [file, output])
    )
  )('keeps %s which the user added to the folder, %j', async (file, output) => {
    const mine = 'model = "mine"\n';
    const copy = await createProject({ claudeOnly: true });
    await move(copy);
    await write(`${copy}/${file}`, mine);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${file}`, '[agents]\nmax_threads = 4\n');

    await staysRecovered(copy, file, mine, output);

    expect(await compile({ force: true })).toBeUndefined();
    expect((await manifest()).files[`${copy}/SKILL.md`]?.recovered).toBeUndefined();
  });

  // The order of the records must not matter
  it.each([false, true])(
    'holds each recovered folder above a file of a nested skill, reversed %s',
    async (isReversed) => {
      const mine = 'Mine.\n';
      const resources = { 'A/SKILL.md': skill('Inner.'), 'A/data.txt': mine };
      const listed = `---\nname: alpha\ndescription: Alpha skill\nreferences:\n  - A/SKILL.md\n---\n\nText.\n`;
      const copy = await createProject({ claudeOnly: true, resources });
      await write(`${SOURCE}/SKILL.md`, listed);
      await expectSettled();
      await move(copy);
      await write(`${SOURCE}/SKILL.md`, listed);
      await write(`${SOURCE}/A/SKILL.md`, skill('Inner.'));
      await write(`${SOURCE}/A/data.txt`, 'Theirs.\n');
      if (isReversed) {
        const old = await manifest();
        const files = Object.fromEntries(Object.entries(old.files).reverse());
        await write(GENERATED_MANIFEST_FILE, JSON.stringify({ ...old, files }));
      }

      await staysRecovered(copy, 'A/data.txt', mine, OVERWRITE);

      expect((await manifest()).files[`${copy}/A/SKILL.md`]?.recovered).toBe(true);
    }
  );

  it('keeps a folder which was renamed to other letter case', async (context) => {
    const mine = 'model = "mine"\n';
    const copy = await createProject({ claudeOnly: true });
    await move(copy);
    await rename(copy, copy.replace(/alpha$/, 'Alpha'));
    // On a disk which reads the case this is another folder
    context.skip(!existsSync(copy));
    await write(`${copy}/.codex/config.toml`, mine);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/.codex/config.toml`, '[agents]\nmax_threads = 4\n');

    await staysRecovered(copy, '.codex/config.toml', mine, OVERWRITE);
  });

  it('keeps the other build as a user of a file in a held folder', async () => {
    const file = 'data/d.txt';
    const copy = await createProject({ claudeOnly: true, resources: { [file]: 'Mine.\n' } });
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${file}`, 'Theirs.\n');
    await config(['claude'], 'universalDir: false\n', OVERWRITE);
    await write('b.yaml', await read('promptscript.yaml'));
    expect(await compile()).toBeUndefined();
    expect(await compile({ config: 'b.yaml' })).toBeUndefined();

    // The first config has no use for the skill of claude any more
    await config(['codex'], '', OVERWRITE);
    expect(await compile({ force: true })).toBeUndefined();

    expect(existsSync(`${copy}/SKILL.md`)).toBe(true);
    expect((await manifest()).files[`${copy}/SKILL.md`]).toBeDefined();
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

describe('a link at the old place which leads to the moved skill', () => {
  it.skipIf(process.platform === 'win32').each([
    ['with the universal folder', false],
    ['in the folder of the tool', true],
  ])('is no source, %s', async (_, claudeOnly) => {
    const copy = await createProject({ claudeOnly, resources: { 'data/d.txt': 'D\n' } });
    await rm(copy, { recursive: true });
    await rename(SOURCE, copy);
    await symlink(`../../${copy}`, SOURCE, 'dir');

    await expectSettled();

    expect(printed()).toContain(KEPT);
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
    expect(await read(`${copy}/data/d.txt`)).toBe('D\n');
    const { files } = await manifest();
    expect(files[`${copy}/SKILL.md`]).toMatchObject({ origin: 'file', recovered: true });
  });
});

describe('a changed skill in a manifest of an earlier release', () => {
  it.each<[string, (copy: string) => Promise<unknown>, boolean, boolean]>([
    ['one more file', (copy) => write(`${copy}/LICENSE`, 'Mine.\n'), true, true],
    ['one file less', (copy) => rm(`${copy}/data/d.txt`), false, false],
  ])('stays also at a second --force, with %s', async (_, change, resource, license) => {
    const copy = await createProject({ claudeOnly: true, resources: { 'data/d.txt': 'D\n' } });
    // The records of 2.0.2 name neither the origin nor the source of such a file
    await forgetOrigins();
    const old = await manifest();
    for (const entry of Object.values(old.files)) delete entry.source;
    await write(GENERATED_MANIFEST_FILE, JSON.stringify(old));
    await rm(copy, { recursive: true });
    await rename(SOURCE, copy);
    await change(copy);
    expect(await compile()).toBeUndefined();

    const { files } = await manifest();
    for (const path of [`${copy}/SKILL.md`, `${copy}/data/d.txt`]) {
      expect(files[path], path).toMatchObject({ origin: 'file', recovered: true });
    }
    expect(await compile({ force: true })).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
    expect(existsSync(`${copy}/data/d.txt`)).toBe(resource);
    expect(existsSync(`${copy}/LICENSE`)).toBe(license);
    expect(await compile({ check: true })).toBeUndefined();
  });
});

describe('a moved skill with an extra file beside an edited universal copy', () => {
  async function moveWithLicense(): Promise<void> {
    await createProject({ resources: { LICENSE: 'Mine.\n' } });
    await rm(CLAUDE, { recursive: true });
    await rename(SOURCE, CLAUDE);
  }

  it.each<[string, () => Promise<unknown>]>([
    ['a compile in between', () => compile()],
    ['one step', async () => undefined],
  ])('is not overwritten, with %s', async (_, between) => {
    await moveWithLicense();
    await between();
    await write(`${UNIVERSAL}/SKILL.md`, skill('Edited.'));
    printed();

    expect(await compile()).toBe(1);

    expect(printed()).toContain(`${CLAUDE}/SKILL.md (its original ${SOURCE}/SKILL.md is gone`);
    expect(await read(`${CLAUDE}/SKILL.md`)).toBe(skill('Text.'));
    expect(await read(`${CLAUDE}/LICENSE`)).toBe('Mine.\n');
  });
});

describe('a recovered folder which lost its SKILL.md', () => {
  const resources = { 'data/d.txt': 'D\n', 'other.txt': 'O\n' };

  it.each<[string, string, string]>([
    ['an added resource', 'notes.txt', 'Mine.\n'],
    ['a changed resource', 'data/d.txt', 'Mine.\n'],
  ])('stays with %s, also with --force', async (_, changed, content) => {
    const copy = await createProject({ claudeOnly: true, resources });
    await move(copy);
    await rm(`${copy}/SKILL.md`);
    await write(`${copy}/${changed}`, content);

    expect(await compile()).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(`${copy}/${changed}`)).toBe(content);
    expect(await read(`${copy}/other.txt`)).toBe('O\n');
    expect(existsSync(`${copy}/data/d.txt`)).toBe(true);
  });

  // A junction on Windows needs an absolute target, as in the link specs
  it.skipIf(process.platform === 'win32')('drops the record below a nested link', async () => {
    const copy = await createProject({ claudeOnly: true, resources });
    await move(copy);
    await rm(`${copy}/SKILL.md`);
    await rename(`${copy}/data`, 'moved-data');
    await symlink('../../../moved-data', `${copy}/data`);

    expect(await compile()).toBeUndefined();
    printed();

    const { files } = await manifest();
    expect(files[`${copy}/data/d.txt`]).toBeUndefined();
    expect(files[`${copy}/other.txt`]).toMatchObject({ recovered: true });
    await diffCommand({ check: true, pager: false });
    expect(process.exitCode, printed()).toBeUndefined();
    expect(await read('moved-data/d.txt')).toBe('D\n');
  });
});

describe('a folder of a recovered skill which is a file now', () => {
  it.each([false, true])('does not stop compile, SKILL.md removed: %s', async (removed) => {
    const copy = await createProject({ claudeOnly: true, resources: { 'data/sub/d.txt': 'D\n' } });
    await move(copy);
    if (removed) await rm(`${copy}/SKILL.md`);
    await rm(`${copy}/data`, { recursive: true });
    await write(`${copy}/data`, 'Mine.\n');

    expect(await compile()).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(`${copy}/data`)).toBe('Mine.\n');
  });
});

describe('the mode of a recovered script', () => {
  const RUN = 'scripts/run.sh';
  const withScript = `---\nname: alpha\ndescription: Alpha skill\nscripts:\n  - ${RUN}\n---\n\nText.\n`;

  it.skipIf(process.platform === 'win32')('is accepted by both checks', async () => {
    const copy = await createProject({ claudeOnly: true });
    await write(`${SOURCE}/SKILL.md`, withScript);
    await write(`${SOURCE}/${RUN}`, '#!/bin/sh\n');
    await expectSettled();
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, withScript);
    await write(`${SOURCE}/${RUN}`, '#!/bin/sh\n');
    await chmod(`${SOURCE}/${RUN}`, 0o755);

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain('Kept the mode of');
    expect(await compile({ check: true })).toBeUndefined();
    printed();
    await diffCommand({ check: true, pager: false });
    const text = printed();
    expect(process.exitCode, text).toBeUndefined();
    expect(text).not.toContain('executable bit differs');
    await diffCommand({ check: true, format: 'json' });
    expect(process.exitCode, printed()).toBeUndefined();
    expect(statSync(`${copy}/${RUN}`).mode & 0o111).toBe(0);
  });

  it.skipIf(process.platform === 'win32').each(['', '  overwrite: true\n'])(
    'does not hold the text of the skill, %j',
    async (output) => {
      const copy = await createProject({ claudeOnly: true });
      await write(`${SOURCE}/SKILL.md`, withScript);
      await write(`${SOURCE}/${RUN}`, '#!/bin/sh\n');
      await expectSettled();
      await move(copy);
      await write(`${SOURCE}/SKILL.md`, withScript);
      await write(`${SOURCE}/${RUN}`, '#!/bin/sh\n');
      await chmod(`${SOURCE}/${RUN}`, 0o755);
      await config(['claude'], 'universalDir: false\n', output);
      await compile();
      await compile();

      await write(`${SOURCE}/SKILL.md`, withScript.replace('Text.', 'New text.'));
      await compile();

      expect(await read(`${copy}/SKILL.md`)).toContain('New text.');
      expect(statSync(`${copy}/${RUN}`).mode & 0o111).toBe(0);
      expect((await manifest()).files[`${copy}/${RUN}`]?.recovered).toBe(true);
    }
  );
});

describe('a source which moved to another place', () => {
  it('is the recorded one, so the next edit is written', async () => {
    const copy = await createProject({ claudeOnly: true });
    await write(
      'promptscript.yaml',
      `${await read('promptscript.yaml')}registry:\n  path: ./registry\n`
    );
    await project('@skills { alpha: { description: "Alpha skill" } }\n');
    await expectSettled();
    await write('registry/@skills/.keep', '');
    await rename(SOURCE, 'registry/@skills/alpha');
    await expectSettled();
    const { files } = await manifest();
    expect(files[`${copy}/SKILL.md`]?.source).toBe('registry/@skills/alpha/SKILL.md');

    await write('registry/@skills/alpha/SKILL.md', skill('Edited.'));

    expect(await compile()).toBeUndefined();
    expect(await read(`${copy}/SKILL.md`)).toContain('Edited.');
  });

  it('and is edited in one step is refused as a possible file of yours', async () => {
    const copy = await createProject({ claudeOnly: true });
    await write(
      'promptscript.yaml',
      `${await read('promptscript.yaml')}registry:\n  path: ./registry\n`
    );
    await project('@skills { alpha: { description: "Alpha skill" } }\n');
    await expectSettled();
    await write('registry/@skills/.keep', '');
    await rename(SOURCE, 'registry/@skills/alpha');
    await write('registry/@skills/alpha/SKILL.md', skill('Edited.'));

    printed();
    expect(await compile()).toBe(1);

    const output = printed();
    expect(output).toContain('Cannot overwrite these files');
    expect(output).toContain(
      `${copy}/SKILL.md (its original ${SOURCE}/SKILL.md is gone, so it can be your own file)`
    );
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
  });
});

describe('an original which is there again with other content', () => {
  it('is not said to be gone', async () => {
    const copy = await createProject({ claudeOnly: true });
    await rm(SOURCE, { recursive: true });
    expect(await compile()).toBeUndefined();
    await otherSource();
    printed();

    expect(await compile()).toBe(1);

    const output = printed();
    expect(output).toContain('Cannot overwrite these files');
    expect(output).not.toContain('is gone');
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));

    await config(['claude'], 'universalDir: false\n', '  overwrite: true\n');
    expect(await compile()).toBeUndefined();
    const kept = printed();
    expect(kept).toContain(`Kept ${copy}/SKILL.md`);
    expect(kept).not.toContain('is gone');
  });
});

describe('something in the place of the original which is no original', () => {
  it.skipIf(process.platform === 'win32').each<[string, () => Promise<unknown>]>([
    ['a folder', () => write(`${SOURCE}/notes/n.txt`, 'N\n')],
    ['a link back to the copy', () => symlink(`${CLAUDE}/SKILL.md`, 'linked.md')],
  ])('is still said to be gone, with %s', async (name, replace) => {
    const copy = await createProject({ claudeOnly: true });
    await rm(SOURCE, { recursive: true });
    expect(await compile()).toBeUndefined();
    await replace();
    // The record can name any path inside the project
    const recorded = await read(GENERATED_MANIFEST_FILE);
    const original = name === 'a folder' ? `${SOURCE}/notes` : 'linked.md';
    await write(
      GENERATED_MANIFEST_FILE,
      recorded.replaceAll(`"${SOURCE}/SKILL.md"`, `"${original}"`)
    );
    await otherSource();
    printed();

    expect(await compile()).toBe(1);

    expect(printed()).toContain(`its original ${original} is gone`);
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
  });
});

describe('a changed skill in the folder of the tool', () => {
  it.each<[string, (copy: string) => Promise<unknown>, boolean, boolean]>([
    ['one more file', (copy) => write(`${copy}/LICENSE`, 'Mine.\n'), true, true],
    ['one file less', (copy) => rm(`${copy}/data/d.txt`), false, false],
  ])('stays at the first compile with --force, with %s', async (_, change, resource, license) => {
    const copy = await createProject({ claudeOnly: true, resources: { 'data/d.txt': 'D\n' } });
    await rm(copy, { recursive: true });
    await rename(SOURCE, copy);
    await change(copy);

    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
    expect(existsSync(`${copy}/data/d.txt`)).toBe(resource);
    expect(existsSync(`${copy}/LICENSE`)).toBe(license);
  });

  it('is not asked about at the first compile', async () => {
    const copy = await createProject({ claudeOnly: true });
    await rm(copy, { recursive: true });
    await rename(SOURCE, copy);
    await write(`${copy}/LICENSE`, 'Mine.\n');
    const confirm = vi.spyOn(defaultPrompts, 'confirm').mockResolvedValue(true);

    await atTerminal(async () => {
      expect(await compile()).toBeUndefined();
    });

    expect(confirm).not.toHaveBeenCalled();
    expect(await read(`${copy}/SKILL.md`)).toBe(skill('Text.'));
  });

  it('keeps a removed resource as an edit when --force comes first', async () => {
    const copy = await createProject({ resources: { 'references/r.md': 'R\n' } });
    await rm(SOURCE, { recursive: true });
    await rm(`${copy}/references/r.md`);

    expect(await compile({ force: true })).toBeUndefined();

    expect(existsSync(`${copy}/SKILL.md`)).toBe(true);
  });
});

describe('the old source which comes back beside an edited recovered file', () => {
  const RESOURCE = 'data/d.txt';

  async function comeBack(mode?: number): Promise<string> {
    const copy = await createProject({ resources: { [RESOURCE]: 'D\n' } });
    await move(copy);
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/${RESOURCE}`, 'D\n');
    if (mode !== undefined) await chmod(`${SOURCE}/${RESOURCE}`, mode);
    await config(['claude', 'codex'], '', '  overwrite: true\n');
    return copy;
  }

  it('does not overwrite it at a later compile with output.overwrite', async () => {
    const copy = await comeBack();
    await write(`${copy}/${RESOURCE}`, 'Edited.\n');

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(await read(`${copy}/${RESOURCE}`)).toBe('Edited.\n');
  });

  it.skipIf(process.platform === 'win32')('does not change its mode later', async () => {
    const copy = await comeBack(0o755);

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(statSync(`${copy}/${RESOURCE}`).mode & 0o111).toBe(0);
    expect(await compile({ check: true })).toBeUndefined();
  });
});

describe('a marked skill with a file which the manifest does not list', () => {
  it('goes with its source, and the file is named', async () => {
    await enterDirectory();
    await config(['claude']);
    await write(
      'promptscript.yaml',
      (await read('promptscript.yaml')).replace('  markers: none\n', '')
    );
    await project();
    await write(`${SOURCE}/SKILL.md`, skill('Text.'));
    await write(`${SOURCE}/data/d.txt`, 'D\n');
    await expectSettled();
    await write(`${CLAUDE}/data/mine.txt`, 'Mine.\n');
    await rm(SOURCE, { recursive: true });
    printed();

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain('the manifest does not list them');
    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(false);
    expect(await read(`${CLAUDE}/data/mine.txt`)).toBe('Mine.\n');
  });
});
