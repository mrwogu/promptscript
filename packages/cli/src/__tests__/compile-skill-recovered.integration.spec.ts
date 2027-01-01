import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import * as pager from '../output/pager.js';
import { defaultPrompts } from '../services.js';
import { GENERATED_MANIFEST_FILE } from '../utils/generated-manifest.js';
import {
  compile,
  enterDirectory,
  expectSettled,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const SOURCE = '.promptscript/skills/alpha';
const UNIVERSAL = '.agents/skills/alpha';
const CLAUDE = '.claude/skills/alpha';
const SKILL = `${UNIVERSAL}/SKILL.md`;
const RESOURCE = `${UNIVERSAL}/references/r.md`;
const OVERLAY = '@extend skills.alpha { description: "Overlay" }\n';

const project = (rest = ''): Promise<void> =>
  write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n${rest}`
  );

const config = (targets = ['claude', 'codex']): Promise<void> =>
  write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${targets.map((name) => `  - ${name}\n`).join('')}` +
      'includePromptScriptSkill: false\noutput:\n  markers: none\n  manifest: true\n'
  );

interface SkillRecord {
  origin?: string;
  source?: string;
  recovered?: boolean;
}

async function record(path: string): Promise<SkillRecord | undefined> {
  const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
    files: Record<string, SkillRecord>;
  };
  return manifest.files[path];
}

function printed(): string {
  const spies = [console.log, console.warn, console.error].map((spy) => vi.mocked(spy));
  const lines = spies.flatMap((spy) => spy.mock.calls.map((call) => call.join(' ')));
  for (const spy of spies) spy.mockClear();
  return lines.join('\n');
}

/**
 * The user moves the compiled skill over its copy, and compiles twice. With `rest` the project
 * names the skill, so the moved folder is read as an installed skill.
 */
async function moveAndCompile(rest = ''): Promise<string> {
  await enterDirectory();
  await config();
  await project();
  await write(`${SOURCE}/SKILL.md`, skillFile('Text.'));
  await write(`${SOURCE}/references/r.md`, 'Reference.\n');
  await expectSettled();
  await rm(UNIVERSAL, { recursive: true });
  await rename(SOURCE, UNIVERSAL);
  const moved = await read(SKILL);
  await project(rest);

  expect(await compile()).toBeUndefined();
  const first = await read(GENERATED_MANIFEST_FILE);
  expect(await compile()).toBeUndefined();
  expect(await read(GENERATED_MANIFEST_FILE)).toBe(first);
  expect(await read(SKILL)).toBe(moved);
  await project();
  printed();
  return moved;
}

async function writeOtherSource(): Promise<void> {
  await write(`${SOURCE}/SKILL.md`, skillFile('Other.'));
  await write(`${SOURCE}/references/r.md`, 'Other reference.\n');
}

/** Run a compile at a terminal which answers the question, and return the spy. */
async function compileAtTerminal(answer: boolean) {
  const confirm = vi.spyOn(defaultPrompts, 'confirm').mockResolvedValue(answer);
  vi.spyOn(pager, 'isTTY').mockReturnValue(true);
  const stdinIsTTY = process.stdin.isTTY;
  Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });
  try {
    expect(await compile()).toBeUndefined();
  } finally {
    Object.defineProperty(process.stdin, 'isTTY', { value: stdinIsTTY, configurable: true });
  }
  return confirm;
}

useCompileHooks();

describe.each([
  ['no declaration names it', ''],
  ['the project named it', OVERLAY],
])('a skill moved over its copy, then compiled, while %s', (_, rest) => {
  it('is kept in the record only for the cleanup', async () => {
    await moveAndCompile(rest);

    for (const path of [SKILL, RESOURCE]) {
      const entry = await record(path);
      expect(entry, path).toMatchObject({ origin: 'file', recovered: true });
      expect(entry?.source, path).toBeUndefined();
    }
  });

  it('is not overwritten by a new source at the old path', async () => {
    const moved = await moveAndCompile(rest);
    await writeOtherSource();

    expect(await compile()).toBe(1);

    expect(printed()).toContain('Cannot overwrite');
    expect(await read(SKILL)).toBe(moved);
    expect(await read(RESOURCE)).toBe('Reference.\n');
  });

  it('is not removed when a new source is there and the target is gone', async () => {
    const moved = await moveAndCompile(rest);
    await writeOtherSource();
    await config(['claude']);

    // With the overlay the copy of claude came from the moved skill, so compile can write it
    const [code, said] = rest ? [undefined, 'Kept unmarked skill copies'] : [1, 'Cannot overwrite'];
    expect(await compile()).toBe(code);

    expect(printed()).toContain(said);
    expect(await read(SKILL)).toBe(moved);
    expect(await read(RESOURCE)).toBe('Reference.\n');
  });

  it('keeps its resource after the user removes SKILL.md, until --force', async () => {
    await moveAndCompile(rest);
    await rm(SKILL);

    expect(await compile()).toBeUndefined();

    expect(printed()).toContain('Run prs compile --force to remove');
    expect(await read(RESOURCE)).toBe('Reference.\n');
    await expectSettled();
    expect(await read(RESOURCE)).toBe('Reference.\n');
    expect(await compile({ force: true })).toBeUndefined();
    expect(existsSync(RESOURCE)).toBe(false);
  });
});

describe('the question about a recovered copy', () => {
  it.each([false, true])('is asked once at a terminal, answer %s', async (answer) => {
    await moveAndCompile();

    const confirm = await compileAtTerminal(answer);

    expect(confirm).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: expect.stringContaining(`${UNIVERSAL}/`),
        default: false,
      })
    );
    expect(existsSync(SKILL)).toBe(!answer);
    expect(existsSync(RESOURCE)).toBe(!answer);
    expect(existsSync(CLAUDE)).toBe(!answer);
  });
});
