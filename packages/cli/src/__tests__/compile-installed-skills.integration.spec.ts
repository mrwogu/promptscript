import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { chmod, readFile, rename, rm, stat, symlink } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

const INSTALLED = '.agents/skills/alpha/SKILL.md';
const REFERENCE = '.agents/skills/alpha/references/r.md';
const CLAUDE = '.claude/skills/alpha/SKILL.md';
const HEAD = '---\nname: alpha\ndescription: Alpha skill\n---\n\n';
const SKILL = `${HEAD}# Alpha\n* one\n* two\n`;
const CONTENT = '@extend skills.alpha { content: """Added line""" }\n';

interface ProjectOptions {
  prs?: string;
  targets?: string[];
  yaml?: string;
}

async function writeProject({
  prs = '',
  targets = ['codex', 'claude'],
  yaml = '',
}: ProjectOptions): Promise<void> {
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets: [${targets.join(', ')}]\n` +
      `includePromptScriptSkill: false\n${yaml}`
  );
  await write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """You are a tester.""" }\n${prs}`
  );
}

async function createProject(options: ProjectOptions = {}, skill = SKILL): Promise<void> {
  await enterDirectory();
  await writeProject(options);
  await write(INSTALLED, skill);
}

/** The text which the console got since the last call. */
function printed(): string {
  const calls = [console.log, console.warn, console.error].flatMap((method) => {
    const mock = vi.mocked(method);
    const texts = mock.mock.calls.map((args) => args.join(' '));
    mock.mockClear();
    return texts;
  });
  return calls.join('\n');
}

const warnings = (text: string): number =>
  text.split('does not change the files of an installed skill').length - 1;

async function diff(options: Parameters<typeof diffCommand>[0] = {}): Promise<unknown> {
  process.exitCode = undefined;
  await diffCommand({ all: true, pager: false, ...options });
  const code = process.exitCode;
  process.exitCode = undefined;
  return code;
}

/** All ways to compile leave the bytes of the installed file and find nothing to do. */
async function expectUntouched(skill = SKILL): Promise<void> {
  const bytes = Buffer.from(skill);
  const { mtimeMs } = await stat(INSTALLED);
  for (const options of [{}, { force: true }, { dryRun: true }, { check: true }, {}]) {
    expect(await compile(options)).toBeUndefined();
    expect(await readFile(INSTALLED)).toEqual(bytes);
  }
  expect(await diff({ check: true })).toBeUndefined();
  expect((await stat(INSTALLED)).mtimeMs).toBe(mtimeMs);
}

useCompileHooks();

describe('an installed skill which a target would write to the same place', () => {
  it.each([
    ['another layout than Prettier', SKILL],
    ['no line break at the end', `${HEAD}Body`],
    ['CRLF line endings', SKILL.replaceAll('\n', '\r\n')],
    ['a byte order mark', `\uFEFF${SKILL}`],
    ['spaces and empty lines at the end', `${HEAD}Body  \n\n\n`],
    ['a list in another indentation', `${HEAD}- one\n    - two\n\n| a | b |\n|-|-|\n| 1 | 2 |\n`],
  ])('stays as it is with %s', async (_name, skill) => {
    await createProject({}, skill);

    await expectUntouched(skill);

    expect(warnings(printed())).toBe(0);
    expect(await read(CLAUDE)).toContain('Alpha skill');
  });

  it.each([
    ['without a manifest', 'output:\n  manifest: false\n'],
    ['without Prettier', 'formatting:\n  postFormat: false\n'],
    ['with a header', 'output:\n  header: "Team file"\n'],
    ['without markers', 'output:\n  markers: none\n'],
    ['with overwrite', 'output:\n  overwrite: true\n'],
  ])('stays as it is %s', async (_name, yaml) => {
    await createProject({ yaml, prs: CONTENT });

    await expectUntouched();
  });

  it.each(['codex', 'openclaw', 'amp', 'cursor'])('stays as it is for %s', async (target) => {
    await createProject({ targets: [target] });

    await expectUntouched();
  });

  it('keeps its mode', async () => {
    await createProject();
    await chmod(INSTALLED, 0o600);

    await expectUntouched();

    if (process.platform !== 'win32') expect((await stat(INSTALLED)).mode & 0o777).toBe(0o600);
  });
});

describe('an installed skill which a .prs file changes', () => {
  it.each([
    ['content', CONTENT, 'Added line'],
    ['a description', '@extend skills.alpha { description: "New words" }\n', 'New words'],
  ])('keeps its text, and other targets have %s', async (_name, prs, text) => {
    await createProject({ prs });

    await expectUntouched();

    expect(await read(CLAUDE)).toContain(text);
  });

  it('gives one warning in each run, with the way out', async () => {
    await createProject({ prs: CONTENT });
    await write(REFERENCE, 'Installed\n');
    printed();

    for (const options of [{}, { force: true }, { check: true }]) {
      await compile(options);
      const text = printed();
      expect(warnings(text)).toBe(1);
      expect(text).toContain('move the folder .agents/skills/alpha to .promptscript/skills/alpha');
    }
    await diff();
    expect(warnings(printed())).toBe(1);
    expect(await diff({ format: 'json', check: true })).toBeUndefined();
    expect(printed()).toContain('"code": "DIFF0006"');
  });

  it('gives the warning once for all builds', async () => {
    await createProject({
      prs: CONTENT,
      yaml: 'builds:\n  a:\n    targets: [codex]\n  b:\n    targets: [codex, claude]\n',
    });
    printed();

    expect(await compile({ allBuilds: true })).toBeUndefined();

    expect(warnings(printed())).toBe(1);
  });

  it.each(['', 'universalDir: false\n'])(
    'gives another way out when the source is in .promptscript/skills (%j)',
    async (yaml) => {
      const local = '.promptscript/skills/alpha/SKILL.md';
      await enterDirectory();
      await writeProject({
        prs: CONTENT,
        targets: ['{ claude: { version: full, skillBaseDir: .promptscript/skills } }'],
        yaml,
      });
      await write(local, SKILL);
      printed();

      expect(await compile({ force: true })).toBeUndefined();

      const text = printed();
      expect(warnings(text)).toBe(1);
      expect(text).toContain('set another skillBaseDir');
      expect(text).not.toContain('move the folder');
      expect(await read(local)).toBe(SKILL);
    }
  );

  it('takes the change when the folder is moved as the warning says', async () => {
    await createProject({ prs: CONTENT });
    await compile();
    await write('.promptscript/skills/.keep', '');
    await rename('.agents/skills/alpha', '.promptscript/skills/alpha');
    printed();

    expect(await compile()).toBeUndefined();

    expect(warnings(printed())).toBe(0);
    expect(await read(INSTALLED)).toContain('Added line');
    expect(await read('.promptscript/skills/alpha/SKILL.md')).toBe(SKILL);
  });

  it('says nothing about a file which has the text already', async () => {
    await createProject({ prs: CONTENT }, `${HEAD}Added line\n`);
    printed();

    await expectUntouched(`${HEAD}Added line\n`);

    expect(warnings(printed())).toBe(0);
  });

  it.each([{ allBuilds: true }, { build: 'a' }, { target: 'codex' }])(
    'keeps its text with %o',
    async (options) => {
      await createProject({
        prs: CONTENT,
        yaml: 'builds:\n  a:\n    targets: [codex]\n  b:\n    targets: [claude]\n',
      });

      expect(await compile({ ...options, force: true })).toBeUndefined();
      expect(await compile(options)).toBeUndefined();

      expect(await read(INSTALLED)).toBe(SKILL);
    }
  );

  it('is written with the change to another output directory', async () => {
    await createProject({ prs: CONTENT, yaml: 'output:\n  baseDir: out\n' });

    expect(await compile()).toBeUndefined();

    expect(await read(INSTALLED)).toBe(SKILL);
    expect(await read(`out/${INSTALLED}`)).toContain('Added line');
    expect(warnings(printed())).toBe(0);
  });

  it('stays when the extend and the target go away', async () => {
    await createProject({ prs: CONTENT });
    await write(REFERENCE, 'Installed\n');
    await compile({ force: true });

    await writeProject({ targets: ['claude'] });
    expect(await compile({ force: true })).toBeUndefined();
    await writeProject({ targets: ['claude'], yaml: 'universalDir: false\n' });
    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(INSTALLED)).toBe(SKILL);
    expect(await read(REFERENCE)).toBe('Installed\n');
  });
});

describe('the other files of an installed skill', () => {
  it.each(['claude', 'github', 'factory'])(
    'get no line of the %s target when it writes to the same folder',
    async (name) => {
      await createProject({
        targets: [`{ ${name}: { version: full, skillBaseDir: .agents/skills } }`],
      });
      await write(REFERENCE, 'Installed\n');
      await write('.agents/skills/alpha/run.sh', '#!/bin/sh\necho 1\n');
      printed();

      await expectUntouched();

      expect(await read(REFERENCE)).toBe('Installed\n');
      expect(await read('.agents/skills/alpha/run.sh')).toBe('#!/bin/sh\necho 1\n');
      expect(warnings(printed())).toBe(0);
    }
  );
});

describe('a generated file in the folder of an installed skill', () => {
  const SHARED = '.promptscript/shared/r.txt';
  const COPY = '.agents/skills/alpha/@shared/r.txt';

  async function manifestFiles(): Promise<Record<string, unknown>> {
    const { files } = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
      files: Record<string, unknown>;
    };
    return files;
  }

  async function shared(text: string): Promise<void> {
    await createProject();
    await write(REFERENCE, 'Installed\n');
    await write(SHARED, text);
    expect(await compile()).toBeUndefined();
    expect(await read(COPY)).toBe(text);
  }

  it.each(['new old\n', 'other\n'])('takes a new text of its source (%j)', async (text) => {
    await shared('old\n');

    await write(SHARED, text);
    expect(await compile({ check: true })).toBe(1);
    expect(await diff({ check: true })).toBe(1);
    expect(await compile()).toBeUndefined();

    expect(await read(COPY)).toBe(text);
    expect(await compile({ check: true })).toBeUndefined();
    await expectUntouched();
    expect(await read(REFERENCE)).toBe('Installed\n');
  });

  it('is not deleted after an edit, when only the SKILL.md goes away', async () => {
    await shared('old\n');
    await write(COPY, 'Text of the user\n');

    await compile();
    await rm(INSTALLED);
    await compile();

    expect(await read(COPY)).toBe('Text of the user\n');
  });

  it('gives no record for a file of the user, and keeps the one of a generated file', async () => {
    await shared('old\n');
    const before = await manifestFiles();
    expect(before[INSTALLED]).toBeUndefined();
    expect(before[REFERENCE]).toBeUndefined();

    // The copy is now the only source of the file
    await rm('.promptscript/shared', { recursive: true });
    await write(COPY, 'Text of the user\n');
    expect(await compile({ force: true })).toBeUndefined();

    expect((await manifestFiles())[COPY]).toEqual(before[COPY]);
    await rm(INSTALLED);
    await compile();
    expect(await read(COPY)).toBe('Text of the user\n');
  });

  it('names only the changed file, not a reference with the line of the target', async () => {
    await createProject({
      targets: ['{ claude: { version: full, skillBaseDir: .agents/skills } }'],
    });
    await write(REFERENCE, 'Installed\n');
    await write('.promptscript/project.prs', (await read('.promptscript/project.prs')) + CONTENT);
    printed();

    expect(await compile()).toBeUndefined();

    const text = printed();
    expect(text).toContain('Kept .agents/skills/alpha/SKILL.md: compile');
    expect(await read(REFERENCE)).toBe('Installed\n');
  });
});

describe('another output in the place of a source', () => {
  async function expectStop(path: string, text: string): Promise<void> {
    for (const options of [{}, { force: true }, { check: true }, { dryRun: true }]) {
      printed();
      expect(await compile(options)).toBe(1);
      expect(printed()).toContain('would replace a file which this run reads as a source');
      expect(await read(path)).toBe(text);
    }
    expect(await diff()).toBe(1);
    expect(existsSync(GENERATED_MANIFEST_FILE)).toBe(false);
  }

  it.each([
    ['a reference', REFERENCE, 'Installed\n'],
    ['the SKILL.md', INSTALLED, SKILL],
  ])('stops for the main file of a target on %s', async (_name, path, text) => {
    await createProject({ targets: [`{ claude: { output: ${path} } }`] });
    await write(REFERENCE, 'Installed\n');

    await expectStop(path, text);
  });

  it.skipIf(process.platform === 'win32')('stops for the file behind a link', async () => {
    await createProject({ targets: ['{ claude: { output: original.md } }'] });
    await rm(INSTALLED);
    await write('original.md', SKILL);
    await symlink('../../../original.md', INSTALLED);

    await expectStop('original.md', SKILL);
  });
});

describe('a skill which compile has generated', () => {
  const LOCAL = '.promptscript/skills/alpha/SKILL.md';
  const inPrs = (text: string): string =>
    `@skills { alpha: { description: "Alpha skill" content: """${text}""" } }\n`;
  const markers = (mode: string): string => `output:\n  markers: ${mode}\n`;

  async function writeSource(kind: string, yaml: string, text: string): Promise<void> {
    await writeProject({ yaml, prs: kind === 'a .prs file' ? inPrs(text) : '' });
    if (kind !== 'a .prs file') await write(LOCAL, `${HEAD}* ${text}\n`);
  }

  async function expectText(text: string): Promise<void> {
    expect(await read(INSTALLED)).toContain(text);
    expect(await read(CLAUDE)).toContain(text);
  }

  describe.each(['a .prs file', 'a local SKILL.md'])('from %s', (kind) => {
    it.each([
      ['timestamp markers', markers('timestamp'), false],
      ['timestamp markers and no manifest', `${markers('timestamp')}  manifest: false\n`, false],
      ['timestamp markers in a clone without the manifest', markers('timestamp'), true],
      ['static markers', markers('static'), false],
      ['static markers and no manifest', `${markers('static')}  manifest: false\n`, false],
      ['static markers in a clone without the manifest', markers('static'), true],
      ['no markers', markers('none'), false],
      // Without markers there is always a manifest
      ['no markers and the manifest turned off', `${markers('none')}  manifest: false\n`, false],
    ])('takes a new text without --force with %s', async (_name, yaml, isClone) => {
      await enterDirectory();
      await writeSource(kind, yaml, 'First');
      expect(await compile()).toBeUndefined();
      await expectText('First');
      const hasManifest = !yaml.includes('manifest: false') || yaml.includes('markers: none');
      expect(existsSync(GENERATED_MANIFEST_FILE)).toBe(hasManifest);
      if (isClone) await rm(GENERATED_MANIFEST_FILE);

      await writeSource(kind, yaml, 'Second');
      printed();
      expect(await compile()).toBeUndefined();

      await expectText('Second');
      expect(warnings(printed())).toBe(0);
      expect(await compile({ check: true })).toBeUndefined();
    });

    it('stops without markers in a clone without the manifest', async () => {
      await enterDirectory();
      await writeSource(kind, markers('none'), 'First');
      await compile();
      await rm(GENERATED_MANIFEST_FILE);

      await writeSource(kind, markers('none'), 'Second');

      expect(await compile()).toBe(1);
      await expectText('First');
      await rm('.agents', { recursive: true });
      expect(await compile({ force: true })).toBeUndefined();
      await expectText('Second');
    });
  });

  it('takes a new text in builds with a shared folder', async () => {
    const yaml = 'builds:\n  a:\n    targets: [codex]\n  b:\n    targets: [codex, claude]\n';
    await enterDirectory();
    await writeSource('a local SKILL.md', yaml, 'First');
    expect(await compile({ allBuilds: true })).toBeUndefined();

    await writeSource('a local SKILL.md', yaml, 'Second');
    expect(await compile({ build: 'a' })).toBeUndefined();
    expect(await read(INSTALLED)).toContain('Second');
    expect(await compile({ allBuilds: true })).toBeUndefined();

    await expectText('Second');
  });

  it('takes the project skill when an old --force has put a marker into the file', async () => {
    await createProject(
      {},
      SKILL.replace(
        '---\n',
        '---\n# promptscript-generated: 2026-12-01T00:00:00.000Z | source: .promptscript/project.prs | target: codex\n'
      )
    );

    await writeSource('a local SKILL.md', '', 'Second');

    expect(await compile()).toBeUndefined();
    await expectText('Second');
  });

  it('does not replace an installed file of the same name without --force', async () => {
    await createProject();
    await writeSource('a local SKILL.md', '', 'First');

    expect(await compile()).toBe(1);
    expect(await read(INSTALLED)).toBe(SKILL);
    expect(await compile({ force: true })).toBeUndefined();
    await writeSource('a local SKILL.md', '', 'Second');
    expect(await compile()).toBeUndefined();

    await expectText('Second');
  });
});
