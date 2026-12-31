import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { readdir, rename, rm } from 'node:fs/promises';
import { diffCommand } from '../commands/diff.js';
import {
  compile,
  enterDirectory,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const SOURCE = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const GEMINI = '.gemini/skills/alpha';
const WAY_BACK = 'move its folder away, run prs compile and move it back';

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
  await enterDirectory();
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

async function configure(from: string, to: string): Promise<void> {
  await write('promptscript.yaml', (await read('promptscript.yaml')).replace(from, to));
}

async function moveSource(target: string): Promise<void> {
  await rm(target, { recursive: true });
  await rename(SOURCE, target);
}

/** The state after a compile which wrote the skill of gemini as skill.md. */
async function useOldGeminiName(directory: string): Promise<void> {
  await rename(`${directory}/${(await readdir(directory)).find(isSkillFile)}`, 'moved.md');
  await rename('moved.md', `${directory}/skill.md`);
  const manifest = await read('.promptscript-generated.json');
  await write(
    '.promptscript-generated.json',
    manifest.replace(`${directory}/SKILL.md`, `${directory}/skill.md`)
  );
}

const isSkillFile = (name: string): boolean => name.toLowerCase() === 'skill.md';

async function kept(directory: string): Promise<string> {
  const skill = await read(`${directory}/SKILL.md`);
  return skill + (await read(`${directory}/references/r.md`));
}

useCompileHooks();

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

  // The switch to markers none turns the manifest on, so there is no record yet.
  it('follows its source with one --force after the markers change to none', async () => {
    await createProject(['claude', 'codex'], '  markers: static\n  manifest: false\n');
    await compile();
    await configure('markers: static', 'markers: none');
    await source('Text.', 'New reference.');

    expect(await compile()).toBe(1);
    expect(await compile({ force: true })).toBeUndefined();
    expect(await read(`${UNIVERSAL}/references/r.md`)).toContain('New reference.');
    expect(await compile()).toBeUndefined();
  });
});

describe('a skill source moved over its copy', () => {
  it('stays in the universal directory when that is turned off in the same step', async () => {
    await createProject(['claude', 'codex']);
    await write(`${SOURCE}/LICENSE`, 'Never copied.\n');
    await compile();
    await moveSource(UNIVERSAL);
    await configure('output:\n', 'universalDir: false\noutput:\n');

    const warn = vi.mocked(console.warn);
    const log = vi.mocked(console.log);

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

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

  it.each([
    ['none', '  markers: none\n'],
    ['static with a manifest', '  markers: static\n  manifest: true\n'],
  ])('stays in the directory of a target, markers %s', async (_, output) => {
    await createProject(['claude'], output);
    await write(`${SOURCE}/data/same.txt`, 'Same.');
    await compile();
    expect(await read(`${CLAUDE}/data/same.txt`)).toBe('Same.');
    await moveSource(CLAUDE);
    const before = await kept(CLAUDE);

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(await kept(CLAUDE)).toBe(before);
    expect(await read(`${CLAUDE}/data/same.txt`)).toBe('Same.');
  });

  it.each([
    ['LF', '\n'],
    ['CRLF', '\r\n'],
  ])('needs confirmation when moved files match the generated ones, %s', async (_, end) => {
    await createProject(['claude']);
    await rm(`${SOURCE}/references`, { recursive: true });
    await write(`${SOURCE}/SKILL.md`, skillFile('Text.').replace(/references:\n.*\n/, ''));
    await write(`${SOURCE}/data/same.txt`, 'Same.\n');
    await compile();
    for (const name of ['SKILL.md', 'data/same.txt']) {
      expect(await read(`${CLAUDE}/${name}`)).toBe(await read(`${SOURCE}/${name}`));
      await write(`${SOURCE}/${name}`, (await read(`${SOURCE}/${name}`)).replaceAll('\n', end));
    }
    await moveSource(CLAUDE);

    expect(await compile()).toBeUndefined();
    expect(await read(`${CLAUDE}/data/same.txt`)).toBe(`Same.${end}`);
    expect(await compile({ force: true })).toBeUndefined();
    expect(existsSync(CLAUDE)).toBe(false);
  });

  it('stays whole with CRLF when one file differs in more than its line endings', async () => {
    await createProject(['claude']);
    await write(`${SOURCE}/data/same.txt`, 'Same.\n');
    await compile();
    for (const name of ['SKILL.md', 'references/r.md', 'data/same.txt']) {
      const text = await read(`${SOURCE}/${name}`);
      await write(`${SOURCE}/${name}`, text.replaceAll('\n', '\r\n'));
    }
    await moveSource(CLAUDE);
    const before = await kept(CLAUDE);

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(await kept(CLAUDE)).toBe(before);
    expect(await read(`${CLAUDE}/data/same.txt`)).toBe('Same.\r\n');
  });

  it('is no stale file any more after a compile without it', async () => {
    await createProject(['claude']);
    await compile();
    await moveSource(CLAUDE);
    const before = await kept(CLAUDE);
    expect(await compile()).toBeUndefined();
    const error = vi.mocked(console.error);
    error.mockClear();
    expect(await compile({ check: true })).toBe(1);
    expect(error.mock.calls.join('\n')).toContain(WAY_BACK);

    await rename(CLAUDE, 'aside');
    expect(await compile()).toBeUndefined();
    await rename('aside', CLAUDE);

    expect(await compile({ check: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect(await kept(CLAUDE)).toBe(before);
  });

  describe('with a skill.md from gemini', () => {
    const DATA = `${GEMINI}/data/same.txt`;

    it.each([
      ['none', '  markers: none\n'],
      ['static with a manifest', '  markers: static\n  manifest: true\n'],
    ])('stays whole, markers %s', async (_, output) => {
      await createProject(['gemini'], output);
      await write(`${SOURCE}/data/same.txt`, 'Same.');
      await compile();
      await useOldGeminiName(GEMINI);
      await moveSource(GEMINI);
      const before = await kept(GEMINI);

      expect(await compile()).toBeUndefined();
      expect(await compile()).toBeUndefined();

      expect(await kept(GEMINI)).toBe(before);
      expect(await read(DATA)).toBe('Same.');
    });

    it('stays whole next to the generated file on a case-sensitive disk', async (context) => {
      await createProject(['gemini']);
      if (existsSync('.PROMPTSCRIPT')) context.skip();
      await write(`${SOURCE}/data/same.txt`, 'Same.');
      await compile();
      await useOldGeminiName(GEMINI);
      await rename(`${SOURCE}/SKILL.md`, `${GEMINI}/SKILL.md`);
      await rm(SOURCE, { recursive: true });

      expect(await compile()).toBeUndefined();

      expect(await kept(GEMINI)).toContain('Text.');
      expect(await read(DATA)).toBe('Same.');
    });

    it('needs confirmation when nobody changed it', async () => {
      await createProject(['gemini']);
      await compile();
      await useOldGeminiName(GEMINI);
      await rm(SOURCE, { recursive: true });

      expect(await compile()).toBeUndefined();
      expect(await read(`${GEMINI}/skill.md`)).toContain('Text.');
      expect(await compile({ force: true })).toBeUndefined();
      expect(existsSync(GEMINI)).toBe(false);
    });
  });

  it.each(['claude', 'gemini'])('stays whole in another skillBaseDir of %s', async (target) => {
    await createProject([`${target}:\n      skillBaseDir: tools/ai`]);
    await write(`${SOURCE}/data/same.txt`, 'Same.');
    await compile();
    const directory = 'tools/ai/alpha';
    expect(existsSync(`${directory}/data/same.txt`)).toBe(true);
    if (target === 'gemini') await useOldGeminiName(directory);
    await moveSource(directory);
    const before = await kept(directory);

    // On a case-sensitive disk the skill.md of gemini is gone after the move
    for (const run of [1, 2, 3]) {
      expect(await compile(), `compile ${run}`).toBeUndefined();
      expect(await kept(directory), `compile ${run}`).toBe(before);
      expect(await read(`${directory}/data/same.txt`), `compile ${run}`).toBe('Same.');
    }

    await rename(directory, 'aside');
    expect(await compile()).toBeUndefined();
    expect(await read('.promptscript-generated.json')).not.toContain(directory);
    await rename('aside', directory);
    expect(await compile({ check: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect(await kept(directory)).toBe(before);
  });

  it.each(['.claude', '.claude/skills', '.claude/commands'])(
    'does not keep the generated files below an own SKILL.md in %s',
    async (folder) => {
      await createProject(['claude']);
      await project('@shortcuts { "/one": { prompt: true content: """One.""" } }\n');
      await compile();
      expect(existsSync('.claude/commands/one.md')).toBe(true);
      await write(`${folder}/SKILL.md`, 'Mine.\n');
      await project();
      await rm(SOURCE, { recursive: true });

      expect(await compile({ force: true })).toBeUndefined();

      expect(existsSync('.claude/commands/one.md')).toBe(false);
      expect(existsSync(CLAUDE)).toBe(false);
      expect(await read(`${folder}/SKILL.md`)).toBe('Mine.\n');
    }
  );

  it('is not found in a folder of commands with an own skill.md', async () => {
    await createProject(['claude']);
    await project('@shortcuts { "/one": { prompt: true content: """One.""" } }\n');
    await compile();
    expect(existsSync('.claude/commands/one.md')).toBe(true);
    await write('.claude/commands/skill.md', 'Mine.\n');
    await project();

    expect(await compile()).toBeUndefined();

    expect(existsSync('.claude/commands/one.md')).toBe(false);
    expect(await read('.claude/commands/skill.md')).toBe('Mine.\n');
  });

  it('is not offered the way back for another file, which would be deleted', async () => {
    await createProject(['codex:\n      version: full'], '  markers: static\n  manifest: true\n');
    await project('@agents { a: { description: "Agent" content: """Text.""" } }\n');
    await compile();
    const file = '.codex/agents/a.toml';
    await write(file, `${await read(file)}# mine\n`);
    await project();
    const error = vi.mocked(console.error);
    error.mockClear();

    expect(await compile({ check: true })).toBe(1);

    const output = error.mock.calls.join('\n');
    expect(output).toContain('1 stale file(s) kept');
    expect(output).not.toContain(WAY_BACK);
  });

  it('does not keep a removed resource of a skill which is still there', async () => {
    await createProject(['claude']);
    await write(`${SOURCE}/data/old.txt`, 'Old.');
    await write(`${SOURCE}/data/other.txt`, 'Other.');
    await compile();
    await write(`${CLAUDE}/data/other.txt`, 'Mine.');
    await rm(`${SOURCE}/data`, { recursive: true });

    expect(await compile()).toBeUndefined();

    expect(existsSync(`${CLAUDE}/data/old.txt`)).toBe(false);
    expect(await read(`${CLAUDE}/data/other.txt`)).toBe('Mine.');
  });

  it('is removed with an edited resource when its SKILL.md has a marker', async () => {
    await createProject(['claude'], '  markers: static\n  manifest: true\n');
    await compile();
    await write(`${CLAUDE}/references/r.md`, 'Mine.\n');
    await rm(SOURCE, { recursive: true });

    expect(await compile()).toBeUndefined();

    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(false);
    expect(await read(`${CLAUDE}/references/r.md`)).toBe('Mine.\n');
  });

  it('still loses the copy of a target that was removed', async () => {
    await createProject(['claude', 'codex']);
    await compile();
    await configure('  - claude\n', '');

    await compile();

    expect(existsSync(`${CLAUDE}/SKILL.md`)).toBe(false);
  });

  it.each([
    ['claude', CLAUDE],
    ['claude:\n      skillBaseDir: tools/ai', 'tools/ai/alpha'],
  ])('removes a known inline skill in %s without confirmation', async (target, folder) => {
    await createProject([target]);
    await rm(SOURCE, { recursive: true });
    await project('@skills { alpha: { description: "Alpha skill" content: """Inline.""" } }\n');
    expect(await compile()).toBeUndefined();
    const path = `${folder}/SKILL.md`;
    const { files } = JSON.parse(await read('.promptscript-generated.json')) as {
      files: Record<string, { origin?: string }>;
    };
    expect(files[path]?.origin).toBe('inline');
    await project();
    vi.mocked(console.log).mockClear();

    expect(await compile()).toBeUndefined();

    expect(existsSync(path)).toBe(false);
    expect(vi.mocked(console.log).mock.calls.join('\n')).not.toContain('Run prs compile --force');
  });
});

describe('a kept copy with a resource', () => {
  it('is named once, by its directory', async () => {
    await createProject(['claude', 'codex']);
    await write(`${SOURCE}/LICENSE`, 'Never copied.\n');
    await compile();
    await moveSource(UNIVERSAL);
    await configure('output:\n', 'universalDir: false\noutput:\n');
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    vi.mocked(console.log).mockClear();

    expect(await compile()).toBeUndefined();

    const lines = [...warn.mock.calls, ...vi.mocked(console.log).mock.calls]
      .map((call) => call.join(' '))
      .filter((line) => line.includes('Kept '));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain(`Delete ${UNIVERSAL} if`);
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

  it.each([
    ['compile', {}],
    ['compile --check', { check: true }],
  ])('%s names the kept copy when the output directory does not exist', async (_, options) => {
    await createProject(['claude', 'codex']);
    await compile();
    await rm(SOURCE, { recursive: true });
    await write(`${UNIVERSAL}/references/r.md`, 'Mine.\n');
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    vi.mocked(console.log).mockClear();

    await compile({ build: 'docs', ...options });

    const output = [...warn.mock.calls, ...vi.mocked(console.log).mock.calls].join('\n');
    expect(output).not.toContain('ENOENT');
    expect(output).toContain(`Delete ${UNIVERSAL} if`);
  });
});

describe('the hint about a kept copy', () => {
  async function output(options: Parameters<typeof compile>[0] = {}): Promise<string> {
    const warn = vi.mocked(console.warn);
    const log = vi.mocked(console.log);
    warn.mockClear();
    log.mockClear();
    await compile(options);
    return [...warn.mock.calls, ...log.mock.calls].map((call) => call.join(' ')).join('\n');
  }

  it('names the directory in the output directory of the build', async () => {
    await createProject(['claude', 'codex']);
    await configure('      - claude\n', '      - claude\n      - codex\n');
    await compile({ build: 'docs' });
    // A build with its own output records no source, so only an inline skill orphans its copy.
    await rm(SOURCE, { recursive: true });
    await project('@skills { alpha: { description: "Alpha skill" content: """Inline.""" } }\n');
    // Without codex, the build no longer writes the copy.
    await configure('      - codex\n', '');

    expect(await output({ build: 'docs' })).toContain(`Delete out/${UNIVERSAL} if`);
  });

  it('does not say to delete the directory of the new SKILL.md after --force', async () => {
    await createProject(['claude', 'codex']);
    await compile();
    await rm(SOURCE, { recursive: true });
    await project('@skills { alpha: { description: "Alpha skill" content: """Inline.""" } }\n');

    const text = await output({ force: true });

    expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain('Inline.');
    expect(text).toContain('delete only the other files');
    expect(text).not.toContain(`Delete ${UNIVERSAL}`);
  });
});
