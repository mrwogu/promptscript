import { describe, expect, it, vi } from 'vitest';
import { rm } from 'node:fs/promises';
import {
  compile,
  enterDirectory,
  read,
  skillFile,
  useCompileHooks,
  write,
} from './skill-compile-harness.js';

const LOCAL = '.promptscript/skills/alpha';
const RESOURCE = '.claude/skills/alpha/references/r.md';
const MANIFEST = '.promptscript-generated.json';

const configure = (mode: string, manifest: boolean): Promise<void> =>
  write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.0.0'\ntargets:\n  - claude\nincludePromptScriptSkill: false\n` +
      `output:\n  markers: ${mode}\n${manifest ? '  manifest: true\n' : ''}`
  );

/** A compiled skill of which the manifest was lost, or is turned on only now. */
async function withoutManifest(mode: string, how: 'lost' | 'turned on'): Promise<void> {
  await enterDirectory();
  await configure(mode, how === 'lost');
  await write(
    '.promptscript/project.prs',
    '@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n'
  );
  await write(`${LOCAL}/SKILL.md`, skillFile('Text.'));
  await write(`${LOCAL}/references/r.md`, 'Reference.\n');
  await compile();
  await configure(mode, true);
  await rm(MANIFEST, { force: true });
}

useCompileHooks();

const CASES = ['static', 'timestamp', 'none'].flatMap((mode) =>
  (['lost', 'turned on'] as const).map((how) => [mode, how] as const)
);

describe.each(CASES)('the first compile with markers %s and a manifest %s', (mode, how) => {
  it('needs no --force for an unchanged resource', async () => {
    await withoutManifest(mode, how);

    expect(await compile()).toBeUndefined();
  });

  it('asks for --force for a changed source, and says why', async () => {
    await withoutManifest(mode, how);
    await write(`${LOCAL}/references/r.md`, 'Second.\n');

    expect(await compile()).toBe(1);

    const errors = vi.mocked(console.error).mock.calls.join('\n');
    expect(errors).toContain(`r.md (no record of it in ${MANIFEST})`);
    expect(errors).toContain('--force');
    expect(await compile({ force: true })).toBeUndefined();
    expect(await read(RESOURCE)).toContain('Second.');
    expect(await compile()).toBeUndefined();
  });

  it('needs no --force for a CRLF checkout', async () => {
    await withoutManifest(mode, how);
    for (const path of [`${LOCAL}/SKILL.md`, `${LOCAL}/references/r.md`, RESOURCE]) {
      await write(path, (await read(path)).replaceAll('\n', '\r\n'));
    }

    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();
  });

  it('does not overwrite an edit of the user', async () => {
    await withoutManifest(mode, how);
    await write(RESOURCE, 'Mine.\n');

    expect(await compile()).toBe(1);
    expect(await read(RESOURCE)).toBe('Mine.\n');
  });
});

describe('a CRLF checkout after the markers change from static to none', () => {
  it('needs no --force', async () => {
    await withoutManifest('static', 'turned on');
    await configure('none', false);
    const files = [`${LOCAL}/SKILL.md`, `${LOCAL}/references/r.md`, RESOURCE];
    for (const path of [...files, '.claude/skills/alpha/SKILL.md']) {
      await write(path, (await read(path)).replaceAll('\n', '\r\n'));
    }

    expect(await compile()).toBeUndefined();
  });
});

describe('a resource of a skill that another source replaced', () => {
  it('is refused without saying that there is no record of it', async () => {
    await enterDirectory();
    await write(
      'promptscript.yaml',
      "id: t\nsyntax: '1.0.0'\ntargets:\n  - claude\n  - codex\nincludePromptScriptSkill: false\n" +
        'registry:\n  path: ./registry\noutput:\n  markers: none\n'
    );
    await write(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.0.0" }\n@identity { """Tester.""" }\n' +
        '@skills { alpha: { description: "Alpha skill" } }\n'
    );
    await write(`${LOCAL}/SKILL.md`, skillFile('Local.'));
    await write(`${LOCAL}/references/r.md`, 'Local.\n');
    await write('registry/@skills/alpha/SKILL.md', skillFile('Registry.'));
    await write('registry/@skills/alpha/references/r.md', 'Registry.\n');
    expect(await compile()).toBeUndefined();
    await rm(LOCAL, { recursive: true });

    expect(await compile()).toBe(1);

    const errors = vi.mocked(console.error).mock.calls.join('\n');
    expect(errors).toContain('.agents/skills/alpha/references/r.md');
    expect(errors).not.toContain('no record of it');
  });
});
