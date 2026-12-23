import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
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

describe('a removal in the diff report', () => {
  it('has the hash and the content of the stale file', async () => {
    await createProject(['claude']);
    await localSkill();
    await compile();
    await rm(LOCAL, { recursive: true });
    const chunks: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      chunks.push(String(chunk));
      return true;
    });
    vi.mocked(console.log).mockImplementation((...parts) => {
      chunks.push(parts.join(' '));
    });

    await diffCommand({ format: 'json', includeContent: true });

    const report = JSON.parse(chunks.join('')) as { changes: Record<string, unknown>[] };
    expect(report.changes).toContainEqual(
      expect.objectContaining({
        path: '.claude/skills/alpha/references/r.md',
        kind: 'removed',
        contentHash: expect.any(String),
        content: expect.stringContaining('Reference.'),
      })
    );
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
