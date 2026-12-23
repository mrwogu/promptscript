import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const LOCAL = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';

function configure(mode: string, extra = '', targets = ['claude', 'codex']): Promise<void> {
  const list = targets.map((name) => `  - ${name}\n`).join('');
  return write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}includePromptScriptSkill: false\n` +
      `output:\n  markers: ${mode}\n  manifest: true\n${extra}`
  );
}

const project = (skills = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${skills}`
  );

async function createProject(mode: string): Promise<void> {
  await enterDirectory();
  await configure(mode);
  await project();
}

async function writeSkill(directory: string): Promise<void> {
  await write(`${directory}/SKILL.md`, skillFile('Text.'));
  await write(`${directory}/references/r.md`, 'Reference.\n');
}

/** List files as releases before this one did: by hash, without an origin. */
async function listAsOlderRelease(paths: string[]): Promise<void> {
  const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
    files: Record<string, { sha256: string; target: string }>;
  };
  for (const path of paths) {
    const sha256 = createHash('sha256')
      .update(await read(path))
      .digest('hex');
    manifest.files[path] = { sha256, target: 'codex' };
  }
  await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));
}

useCompileHooks();

describe.each(['none', 'static'])('universalDir turned off with markers %s', (mode) => {
  it('keeps a hand-written skill that an older manifest lists', async () => {
    await createProject(mode);
    await compile();
    await writeSkill(UNIVERSAL);
    await listAsOlderRelease([`${UNIVERSAL}/SKILL.md`, `${UNIVERSAL}/references/r.md`]);
    await configure(mode, 'universalDir: false\n');

    await compile();
    await compile();

    expect(await read(`${UNIVERSAL}/SKILL.md`)).toContain('Text.');
    expect(await read(`${UNIVERSAL}/references/r.md`)).toBe('Reference.\n');
  });

  it('still removes a generated copy with its skill', async () => {
    await createProject(mode);
    await configure(mode, 'universalDir: false\n');
    await project('@skills { alpha: { description: "A" content: """Text.""" } }\n');
    await compile();
    await project();

    await compile();

    expect(existsSync(`${UNIVERSAL}/SKILL.md`)).toBe(false);
  });
});

describe.each(['none', 'static'])('a resource of the user with markers %s', (mode) => {
  it('is not removed because the skill file next to it was created', async () => {
    await createProject(mode);
    await configure(mode, '', ['claude']);
    await writeSkill(LOCAL);
    await compile();
    const planned = await read(`${CLAUDE}/references/r.md`);
    await rm(CLAUDE, { recursive: true });
    await rm(GENERATED_MANIFEST_FILE);
    await write(`${CLAUDE}/references/r.md`, planned);

    await compile();
    await compile();
    await rm(LOCAL, { recursive: true });
    await compile();
    await compile();

    expect(await read(`${CLAUDE}/references/r.md`)).toBe(planned);
  });
});

describe('a resource that no run wrote since the manifest was lost, markers none', () => {
  it('needs one more --force when its source changes', async () => {
    await createProject('none');
    await writeSkill(LOCAL);
    await compile();
    await rm(GENERATED_MANIFEST_FILE);
    await write(`${LOCAL}/SKILL.md`, skillFile('Second.'));
    await compile({ force: true });

    await write(`${LOCAL}/references/r.md`, 'Second.\n');

    expect(await compile()).toBe(1);
    expect(await compile({ force: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();
  });
});
