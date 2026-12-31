import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { diffCommand } from '../commands/diff.js';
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

function configure(targets: string[], output: string): Promise<void> {
  const list = targets.map((name) => `  - ${name}\n`).join('');
  return write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n${list}includePromptScriptSkill: false\n` +
      `output:\n  markers: none\n${output}`
  );
}

const project = (path: string, id: string, blocks: string): Promise<void> =>
  write(path, `@meta { id: "${id}" syntax: "1.0.0" }\n${blocks}`);

async function createProject(targets: string[], output = ''): Promise<void> {
  await enterDirectory();
  await configure(targets, output);
  await project('.promptscript/project.prs', 't', '@identity { """Tester.""" }\n');
}

async function localSkill(directory = LOCAL): Promise<void> {
  await write(`${directory}/SKILL.md`, skillFile('Text.'));
  await write(`${directory}/references/r.md`, 'Reference.\n');
}

useCompileHooks();

describe('a resource-only compile', () => {
  it('writes the manifest into an output directory that does not exist yet', async () => {
    await createProject(['claude'], '  baseDir: fresh\n  resources:\n    - skills\n');

    expect(await compile()).toBeUndefined();

    expect(existsSync(`fresh/${GENERATED_MANIFEST_FILE}`)).toBe(true);
  });

  it('has no removals in diff, as compile removes nothing', async () => {
    await createProject(['claude', 'codex']);
    await localSkill();
    await compile();
    await configure(['claude'], '  resources:\n    - skills\n');
    expect(await compile({ check: true })).toBeUndefined();
    const log = vi.mocked(console.log);
    log.mockClear();

    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBeUndefined();
    expect(log.mock.calls.join('\n')).not.toContain('removed');
  });
});

const RESOURCE = '.claude/skills/alpha/references/r.md';

/** Make the compiled resource an empty file that the manifest lists as its own. */
async function emptyResource(): Promise<void> {
  const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
    files: Record<string, { sha256: string }>;
  };
  const entry = manifest.files[RESOURCE];
  if (entry) entry.sha256 = createHash('sha256').update('').digest('hex');
  await write(GENERATED_MANIFEST_FILE, JSON.stringify(manifest));
  await write(RESOURCE, '');
}

async function diffChanges(): Promise<Record<string, unknown>[]> {
  const chunks: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    chunks.push(String(chunk));
    return true;
  });
  vi.mocked(console.log).mockImplementation((...parts) => {
    chunks.push(parts.join(' '));
  });
  await diffCommand({ format: 'json', includeContent: true });
  return (JSON.parse(chunks.join('')) as { changes: Record<string, unknown>[] }).changes;
}

describe('a removal in the diff report', () => {
  it.each([
    ['a file', false, expect.stringContaining('Reference.')],
    ['an empty file', true, ''],
  ])('has the hash and the content of %s', async (_, empty, content: unknown) => {
    await createProject(['claude']);
    await localSkill();
    await compile();
    if (empty) await emptyResource();
    // The original skill remains available when the Claude output is retired.
    await configure(['codex'], '');

    expect(await diffChanges()).toContainEqual(
      expect.objectContaining({
        path: RESOURCE,
        kind: 'removed',
        contentHash: expect.any(String),
        content,
      })
    );
  });
});

describe('a resource-only diff', () => {
  it('passes over the files that compile does not write', async () => {
    await createProject(['claude'], '  resources:\n    - skills\n');
    await localSkill();
    await compile();
    expect(existsSync('CLAUDE.md')).toBe(false);

    await diffCommand({ check: true, pager: false });

    expect(process.exitCode).toBeUndefined();
  });
});

describe('the origin of an inherited skill that the project writes itself', () => {
  it.each([
    ['@inherit', '@skills { alpha: { description: "Mine" content: """Inline.""" } }\n'],
    ['@extend', '@extend skills.alpha { content: """Inline.""" }\n'],
  ])('is inline: %s', async (_, override) => {
    await createProject(['claude', 'codex']);
    await localSkill('shared/.promptscript/skills/alpha');
    await project(
      'shared/.promptscript/base.prs',
      'b',
      '@skills { alpha: { description: "Alpha skill" } }\n'
    );
    await project(
      '.promptscript/project.prs',
      't',
      `@inherit ../shared/.promptscript/base\n${override}`
    );

    expect(await compile()).toBeUndefined();

    expect(await read('.agents/skills/alpha/SKILL.md')).toContain('Inline.');
    const manifest = JSON.parse(await read(GENERATED_MANIFEST_FILE)) as {
      files: Record<string, { origin?: string; source?: string }>;
    };
    const entry = manifest.files['.agents/skills/alpha/SKILL.md'];
    expect(entry?.origin).toBe('inline');
    expect(entry?.source).toBeUndefined();
  });
});
