import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { readdir, rename, rm } from 'node:fs/promises';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const MANIFEST = '.promptscript-generated.json';

useCompileHooks();

async function createProject(targets: string[]): Promise<void> {
  await enterDirectory();
  await setTargets(targets);
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.6.0" }\n@identity { """The text.""" }\n' +
      '@context { """The notes.""" }\n@restrictions { - "Never push" }\n@shortcuts { "/go": "Go" }\n'
  );
}

function setTargets(targets: string[]): Promise<void> {
  const list = targets.map((target) => `  - ${target}\n`).join('');
  return write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n${list}includePromptScriptSkill: false\n`
  );
}

const printed = (method: 'log' | 'warn' | 'error'): string =>
  vi.mocked(console[method]).mock.calls.flat().join('\n');
const output = (): string => printed('log') + printed('warn') + printed('error');

describe('targets which share AGENTS.md', () => {
  it('compiles targets with the same file without a warning, also with --strict', async () => {
    await createProject(['codex', 'opencode', 'pi', 'kode', 'amp']);

    expect(await compile({ strict: true })).toBeUndefined();

    expect(await read('AGENTS.md')).toContain('The text.');
    expect(output()).not.toContain('PS4001');
    expect(output()).not.toContain('conflict');
  });

  it.each([[['codex', 'factory']], [['factory', 'codex']]])(
    'uses the file of factory with the targets %j and names both',
    async (targets) => {
      await createProject(targets);

      expect(await compile()).toBeUndefined();

      expect(await read('AGENTS.md')).toContain('target: factory');
      expect(output()).toContain(
        "The file of 'factory' is used, the file of 'codex' is not written."
      );
      await expectSettled();
    }
  );

  it('writes nothing with --strict when the files differ', async () => {
    await createProject(['codex', 'factory']);

    expect(await compile({ strict: true })).toBe(1);

    expect(printed('error')).toContain("Set `output` of 'codex' or 'factory'");
    expect(existsSync('AGENTS.md')).toBe(false);
  });

  it('names the used file with --strict and three targets', async () => {
    await createProject(['codex', '{ antigravity: { version: agents-md } }', 'factory']);

    expect(await compile({ strict: true })).toBe(1);

    expect(printed('error')).toContain("The file of 'factory' is used");
    expect(printed('error')).not.toContain("The file of 'antigravity' is used");
  });

  it('has no conflict when one target writes to another path', async () => {
    await createProject(['codex', '{ factory: { output: FACTORY.md } }']);

    expect(await compile({ strict: true })).toBeUndefined();

    expect(await read('AGENTS.md')).toContain('target: codex');
    expect(await read('FACTORY.md')).toContain('target: factory');
    expect(output()).not.toContain('PS4001');
  });

  it.each([
    ['github', 'codex'],
    ['github', 'opencode'],
    ['opencode', 'github'],
  ])('uses the shared file with %s and %s, and Copilot loses nothing', async (...targets) => {
    await createProject(['github']);
    expect(await compile()).toBeUndefined();
    const short = await read('AGENTS.md');
    await setTargets(targets);

    expect(await compile({ strict: true })).toBeUndefined();

    expect(output()).not.toContain('PS4001');
    const shared = await read('AGENTS.md');
    expect(shared).not.toContain('target: github');
    const copilot = await read('.github/copilot-instructions.md');
    for (const text of ['The text.', 'The notes.']) {
      expect(short).toContain(text);
      expect(shared).toContain(text);
      expect(copilot).toContain(text);
    }
    expect(short).toContain('Never push');
    expect(shared).toContain('Never push');
    // The file of Copilot writes a restriction as a "don't"
    expect(copilot).toContain("Don't push");
  });

  it('never replaces an AGENTS.md which the user wrote', async () => {
    await createProject(['pi']);
    await write('AGENTS.md', '# My rules\n');

    expect(await compile()).toBe(1);

    expect(await read('AGENTS.md')).toBe('# My rules\n');
    expect(printed('error')).toContain('AGENTS.md');
  });

  it('keeps the old path with output', async () => {
    await createProject(['{ opencode: { output: OPENCODE.md } }']);

    expect(await compile()).toBeUndefined();

    expect(await read('OPENCODE.md')).toContain('The text.');
    expect(existsSync('AGENTS.md')).toBe(false);
  });

  it('removes the old file when the manifest lists it, and keeps an edited one', async () => {
    await createProject([
      '{ openclaw: { output: INSTRUCTIONS.md } }',
      '{ mux: { output: .mux/rules/project.md } }',
    ]);
    expect(await compile()).toBeUndefined();
    await write('INSTRUCTIONS.md', `${await read('INSTRUCTIONS.md')}\nMine.\n`);
    await setTargets(['openclaw', 'mux']);

    expect(await compile()).toBeUndefined();

    expect(existsSync('.mux')).toBe(false);
    expect(await read('INSTRUCTIONS.md')).toContain('Mine.');
    expect(await read('AGENTS.md')).toContain('The text.');
  });
});

it('writes one skill for openclaw and codex', async () => {
  await createProject(['codex', 'openclaw']);
  await write(
    '.promptscript/skills/alpha/SKILL.md',
    '---\nname: alpha\ndescription: Alpha\n---\n\nDo it.\n'
  );

  expect(await compile({ strict: true })).toBeUndefined();

  expect(await read('.agents/skills/alpha/SKILL.md')).toContain('Do it.');
  expect(existsSync('.openclaw')).toBe(false);
  expect(output()).not.toContain('PS4001');
  await expectSettled();
});

describe('the skill file of gemini', () => {
  const folder = '.gemini/skills/alpha';

  /** The state after a compile with 1.29.1, which wrote the name in lower case. */
  async function createOldSkill(): Promise<void> {
    await createProject(['gemini']);
    await write(
      '.promptscript/skills/alpha/SKILL.md',
      '---\nname: alpha\ndescription: Alpha\n---\n\nDo it.\n'
    );
    expect(await compile()).toBeUndefined();
    await rename(`${folder}/SKILL.md`, `${folder}/skill.md`);
  }

  it.each([true, false])('gets the name SKILL.md, with a manifest: %s', async (hasManifest) => {
    await createOldSkill();
    if (hasManifest)
      await write(MANIFEST, (await read(MANIFEST)).replace(/SKILL\.md/g, 'skill.md'));
    else await rm(MANIFEST);
    const ignoresCase = existsSync(`${folder}/SKILL.md`);

    expect(await compile()).toBeUndefined();

    // Where case counts, the old file goes only when the manifest lists it
    const isOldGone = hasManifest || ignoresCase;
    const names = (await readdir(folder)).sort((a, b) => (a < b ? -1 : 1));
    expect(names).toEqual(isOldGone ? ['SKILL.md'] : ['SKILL.md', 'skill.md']);
    expect(await read(`${folder}/SKILL.md`)).toContain('Do it.');
    await expectSettled();
  });

  it('stays when another build which wrote the old name no longer has the skill', async () => {
    await createOldSkill();
    const config = await read('promptscript.yaml');
    const builds = 'builds:\n  docs:\n    entry: .promptscript/docs.prs\n    targets: [gemini]\n';
    await write('promptscript.yaml', `${config}${builds}`);
    await write('.promptscript/docs.prs', '@meta { id: "d" syntax: "1.6.0" }\n');
    const manifest = JSON.parse(await read(MANIFEST)) as { files: Record<string, object> };
    const entry = manifest.files[`${folder}/SKILL.md`];
    manifest.files = { [`${folder}/skill.md`]: { ...entry, build: 'docs' } };
    await write(MANIFEST, JSON.stringify(manifest));

    expect(await compile()).toBeUndefined();
    await rm('.promptscript/skills', { recursive: true });
    expect(await compile({ build: 'docs' })).toBeUndefined();

    expect(await read(`${folder}/SKILL.md`)).toContain('Do it.');
  });

  it('keeps the old name in a dry run', async () => {
    await createOldSkill();

    await compile({ dryRun: true });

    expect(await readdir(folder)).toEqual(['skill.md']);
  });
});
