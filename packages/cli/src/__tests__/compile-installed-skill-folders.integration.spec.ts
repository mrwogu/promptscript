import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { chmod, lstat, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE, hashContent } from '../utils/generated-manifest.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const FOLDER = '.agents/skills/alpha';
const SHARED = '.promptscript/shared/r.txt';
const ADDED = `${FOLDER}/@shared/r.txt`;
const COPY = '.claude/skills/alpha/@shared/r.txt';
const SKILL = '---\nname: alpha\ndescription: Alpha skill\n---\n\n# Alpha\n';
const NO_MANIFEST = 'output:\n  manifest: false\n';
const LISTED = '@extend skills.alpha { references: ["./references/own.md"] }\n';

interface ProjectOptions {
  yaml?: string;
  prs?: string;
  targets?: string;
  skill?: string;
}

async function writeProject({
  yaml = '',
  prs = '',
  targets = 'codex, claude',
}: ProjectOptions = {}): Promise<void> {
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets: [${targets}]\nincludePromptScriptSkill: false\n${yaml}`
  );
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n${prs}`
  );
}

async function createProject(options: ProjectOptions = {}): Promise<void> {
  await enterDirectory();
  await writeProject(options);
  await write(`${FOLDER}/SKILL.md`, options.skill ?? SKILL);
  await write(SHARED, 'one\n');
}

/** Names, modes and bytes of all which the folder has. */
async function snapshot(folder = FOLDER): Promise<string[]> {
  const names = (await readdir(folder, { recursive: true })).sort();
  return Promise.all(
    names.map(async (name) => {
      const path = join(folder, name);
      const stat = await lstat(path);
      const bytes = stat.isDirectory() ? '' : (await readFile(path)).toString('base64');
      return `${name} ${stat.mode} ${bytes}`;
    })
  );
}

async function diff(): Promise<unknown> {
  process.exitCode = undefined;
  await diffCommand({ all: true, pager: false, check: true });
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

/** All ways to compile leave the folder as it is, and the checks pass after that. */
async function expectFolderKept(): Promise<void> {
  const before = await snapshot();
  for (const options of [{}, { force: true }, { dryRun: true }, {}]) {
    expect(await compile(options)).toBeUndefined();
    expect(await snapshot()).toEqual(before);
  }
  expect(await compile({ check: true })).toBeUndefined();
  expect(await diff()).toBeUndefined();
  expect(await snapshot()).toEqual(before);
}

const output = (): string =>
  [console.log, console.warn, console.error]
    .flatMap((method) => vi.mocked(method).mock.calls.map((args) => args.join(' ')))
    .join('\n');

const lastLine = async (path: string): Promise<string | undefined> =>
  (await read(path)).trim().split('\n').at(-1);

const manifest = (): Promise<string> => read(GENERATED_MANIFEST_FILE);

/** What a manifest of an earlier version says about files which it has written. */
async function record(paths: readonly string[]): Promise<void> {
  const data = JSON.parse(await manifest()) as { files: Record<string, unknown> };
  for (const path of paths) {
    data.files[path] = { sha256: hashContent(await read(path)), target: 'codex' };
  }
  await write(GENERATED_MANIFEST_FILE, `${JSON.stringify(data, null, 2)}\n`);
}

useCompileHooks();

describe.each([
  ['with a manifest', ''],
  ['without a manifest', NO_MANIFEST],
])('the folder of an installed skill, %s', (_name, yaml) => {
  it('gets no shared file, and the other target has it', async () => {
    await createProject({ yaml });

    await expectFolderKept();

    expect(existsSync(ADDED)).toBe(false);
    expect(await lastLine(COPY)).toBe('one');
    expect(output()).not.toContain('is installed, so compile adds no files');
  });

  it.each([
    ['a file of the user', 'mine\n'],
    ['a text which quotes the marker', 'See # promptscript-generated: in the example\n'],
    ['other whitespace than the shared file', '  one\n'],
    ['CRLF line endings', 'one\r\n'],
  ])('keeps %s at the place of a shared file', async (_case, content) => {
    await createProject({ yaml });
    await write(ADDED, content);

    await expectFolderKept();
  });

  it.skipIf(process.platform === 'win32')('keeps the mode of a file', async () => {
    await createProject({ yaml });
    await write(ADDED, 'one\n');
    await chmod(SHARED, 0o755);

    await expectFolderKept();
  });

  it('warns when the skill names a shared file which is not there', async () => {
    await createProject({ yaml, skill: `${SKILL}Read @shared/r.txt.\n` });

    await expectFolderKept();

    expect(output()).toContain('The skill "alpha" in .agents/skills/alpha is installed');
    expect(output()).toContain('does not have: @shared/r.txt.');
    expect(output()).toContain('move the folder to .promptscript/skills/alpha');
  });

  it('warns about a listed file which is not there', async () => {
    await createProject({ yaml, prs: LISTED });
    await write('.promptscript/references/own.md', 'one\n');

    await expectFolderKept();

    expect(output()).toContain('does not have: references/own.md.');
    expect(await lastLine('.claude/skills/alpha/references/own.md')).toBe('one');
  });
});

describe('which skill counts as installed', () => {
  it('also one in a folder below skills', async () => {
    const folder = '.agents/skills/team/alpha';
    await createProject();
    await rm(FOLDER, { recursive: true });
    await write(`${folder}/SKILL.md`, SKILL);
    await write(
      'promptscript.yaml',
      "id: t\nsyntax: '1.0.0'\ntargets:\n  - claude:\n      skillBaseDir: .agents/skills/team\n" +
        'includePromptScriptSkill: false\n'
    );
    const before = await snapshot(folder);

    expect(await compile()).toBeUndefined();
    expect(await compile({ force: true })).toBeUndefined();

    expect(await snapshot(folder)).toEqual(before);
  });

  it('not a skill of .promptscript/skills which a target writes to', async () => {
    await createProject();
    await rm(FOLDER, { recursive: true });
    await write('.promptscript/skills/alpha/SKILL.md', SKILL);
    await write(
      'promptscript.yaml',
      "id: t\nsyntax: '1.0.0'\ntargets:\n  - claude:\n      skillBaseDir: .promptscript/skills\n" +
        'includePromptScriptSkill: false\n'
    );

    await compile();
    await compile({ force: true });

    expect(await lastLine('.promptscript/skills/alpha/@shared/r.txt')).toBe('one');
  });
});

describe('an append to an installed SKILL.md', () => {
  it('stops compile and diff', async () => {
    await createProject();
    await compile();
    await writeProject({ prs: '@extend skills.alpha.content { """One""" }\n' });
    const before = await snapshot();

    expect(await compile()).toBe(1);
    expect(await diff()).toBe(1);

    expect(output()).toContain('Refusing to write an appended text');
    expect(await snapshot()).toEqual(before);
  });
});

describe('files which an earlier version wrote into an installed skill', () => {
  it('stay and are named once', async () => {
    await createProject();
    await compile();
    await write(ADDED, 'one\n');
    await record([ADDED]);
    const before = await snapshot();
    expect(await compile({ check: true })).toBe(1);
    expect(await diff()).toBe(1);

    expect(await compile()).toBeUndefined();

    expect(await snapshot()).toEqual(before);
    expect(output()).toContain(`you can delete them: ${ADDED}`);
    expect(await manifest()).not.toContain(ADDED);
    vi.mocked(console.log).mockClear();
    vi.mocked(console.warn).mockClear();
    await expectFolderKept();
    expect(output()).not.toContain('you can delete them');
  });

  it('stay when the listed reference is removed', async () => {
    await createProject();
    await compile();
    await write(`${FOLDER}/references/own.md`, 'one\n');
    await record([`${FOLDER}/references/own.md`]);

    await expectFolderKept();
  });

  it('stay when the target which wrote them is removed', async () => {
    await createProject();
    await compile();
    await write(ADDED, 'one\n');
    await record([ADDED]);
    await writeProject({ targets: 'claude' });

    await expectFolderKept();
  });

  it('are not deleted as a source of the user below @shared', async () => {
    const source = '.promptscript/parts/@shared/a.prs';
    await createProject();
    await compile();
    await write(source, 'one\n');
    await record([source]);

    await compile();
    await compile({ force: true });

    expect(await read(source)).toBe('one\n');
  });

  it('stop compile with both names when a listed reference has a new text', async () => {
    await createProject({ prs: LISTED });
    await write('.promptscript/references/own.md', 'two\n');
    await write(`${FOLDER}/references/own.md`, 'one\n');
    const before = await snapshot();

    expect(await compile()).toBe(1);

    expect(output()).toContain('.agents/skills/alpha/references/own.md');
    expect(output()).toContain('.promptscript/references/own.md');
    expect(await snapshot()).toEqual(before);
    await rm(`${FOLDER}/references/own.md`);
    expect(await compile()).toBeUndefined();
  });
});

describe('a skill which compile generates', () => {
  it('still gets the shared files', async () => {
    await createProject();
    await rm(`${FOLDER}/SKILL.md`);
    await write('.promptscript/skills/alpha/SKILL.md', SKILL);

    expect(await compile()).toBeUndefined();

    expect(await lastLine(ADDED)).toBe('one');
    expect(await lastLine(COPY)).toBe('one');
  });
});
