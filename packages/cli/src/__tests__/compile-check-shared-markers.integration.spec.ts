import { describe, expect, it } from 'vitest';
import { rm } from 'node:fs/promises';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

const MANIFEST = '.promptscript-generated.json';
const SKILL = '.claude/skills/s/SKILL.md';

const entry = (name: string, text = 'Same text.'): Promise<void> =>
  write(
    `.promptscript/${name}.prs`,
    `@meta { id: "t" syntax: "1.6.0" }\n@skills { s: { description: "Skill" content: """${text}""" } }\n`
  );

const configure = (a: string, b: string, markers: string): Promise<void> =>
  write(
    'promptscript.yaml',
    `id: t
syntax: '1.6.0'
input:
  entry: .promptscript/a.prs
targets:
  - claude
includePromptScriptSkill: false
output:
  markers: ${markers}
builds:
  a:
    entry: .promptscript/a.prs
    targets: [${a}]
  b:
    entry: .promptscript/b.prs
    targets: [${b}]
`
  );

describe('compile --check --all-builds with a file shared by builds', () => {
  it.each(['static', 'timestamp'] as const)(
    'passes when only the marker source differs (%s)',
    async (markers) => {
      await enterDirectory();
      await entry('a');
      await entry('b');
      await configure('claude', 'claude', markers);

      expect(await compile({ allBuilds: true })).toBeUndefined();
      const generated = await read(SKILL);
      expect(generated).toContain('source: .promptscript/b.prs');

      expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
      expect(await read(SKILL)).toBe(generated);

      await entry('a', 'Other text.');
      await entry('b', 'Other text.');
      expect(await compile({ allBuilds: true, check: true })).toBe(1);
    }
  );

  it('fails when the builds write different content', async () => {
    await enterDirectory();
    await entry('a', 'One.');
    await entry('b', 'Two.');
    await configure('claude', 'claude', 'static');

    expect(await compile({ allBuilds: true })).toBeUndefined();
    expect(await compile({ allBuilds: true, check: true })).toBe(1);
  });

  it('fails when the shared file on disk was edited', async () => {
    await enterDirectory();
    await entry('a');
    await entry('b');
    await configure('claude', 'claude', 'static');

    expect(await compile({ allBuilds: true })).toBeUndefined();
    await write(SKILL, (await read(SKILL)) + '\nEdited by hand.\n');
    expect(await compile({ allBuilds: true, check: true })).toBe(1);
  });

  it('fails when the manifest does not list the shared builds', async () => {
    await enterDirectory();
    await entry('a');
    await entry('b');
    await configure('claude', 'claude', 'static');

    expect(await compile({ allBuilds: true })).toBeUndefined();
    const manifest = JSON.parse(await read(MANIFEST));
    delete manifest.files[SKILL].also;
    await write(MANIFEST, JSON.stringify(manifest));
    expect(await compile({ allBuilds: true, check: true })).toBe(1);

    await rm(MANIFEST);
    expect(await compile({ allBuilds: true, check: true })).toBe(1);
  });

  it.each(['static', 'timestamp'] as const)(
    'passes when two targets of different builds write the same files (%s)',
    async (markers) => {
      await enterDirectory();
      await entry('a');
      await write(
        '.promptscript/a.prs',
        [await read('.promptscript/a.prs'), '@identity { """You are a helper.""" }', ''].join('\n')
      );
      await write('.promptscript/b.prs', await read('.promptscript/a.prs'));
      await configure('claude', 'grok', markers);

      expect(await compile({ allBuilds: true })).toBeUndefined();
      expect(await read(SKILL)).toContain('target: grok');
      expect(await read('CLAUDE.md')).toContain('target: grok');
      expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
    }
  );

  it('fails when the marker of a shared file names no build', async () => {
    await enterDirectory();
    await entry('a');
    await entry('b');
    await configure('claude', 'claude', 'static');

    expect(await compile({ allBuilds: true })).toBeUndefined();
    expect(await compile({ build: 'a', check: true })).toBe(1);
    const generated = await read(SKILL);
    await write(
      SKILL,
      generated.replace('source: .promptscript/b.prs', 'source: .promptscript/c.prs')
    );
    expect(await compile({ allBuilds: true, check: true })).toBe(1);
  });
});
