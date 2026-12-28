import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

const MANIFEST = '.promptscript-generated.json';
const SKILL = '.claude/skills/s/SKILL.md';
const RESOURCE = '.claude/skills/s/references/r.md';
const NONE = 'output:\n  markers: none\n';

const inline = (text: string): string =>
  `@skills { s: { description: "Skill" content: """${text}""" } }`;

const entry = (name: string, blocks = ''): Promise<void> =>
  write(
    `.promptscript/${name}.prs`,
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """You.""" }\n${blocks}\n`
  );

interface Build {
  entry?: string;
  targets?: string;
}

const settings = (builds: Record<string, Build>, extra = ''): string => {
  const list = Object.entries(builds).map(
    ([name, { entry: file = 'a', targets = 'claude' }]) =>
      `  ${name}:\n    entry: .promptscript/${file}.prs\n    targets: [${targets}]\n`
  );
  const profiles = list.length > 0 ? ['builds:\n', ...list].join('') : '';
  return (
    `id: t\nsyntax: '1.6.0'\ninput:\n  entry: .promptscript/a.prs\ntargets:\n  - claude\n` +
    `includePromptScriptSkill: false\n${profiles}${extra}`
  );
};

const configure = (builds: Record<string, Build>, extra?: string): Promise<void> =>
  write('promptscript.yaml', settings(builds, extra));

interface User {
  target?: string;
  build?: string;
  project?: string;
}

/** The builds and configs which the manifest names for a file, in its order. */
async function usersOf(path = SKILL): Promise<string[]> {
  const { files } = JSON.parse(await read(MANIFEST)) as {
    files: Record<string, User & { also?: User[] }>;
  };
  const file = files[path];
  return file ? [file, ...(file.also ?? [])].map((user) => user.build ?? user.project ?? '-') : [];
}

/** Compile a build, which has to end without an error. */
async function build(name: string): Promise<void> {
  expect(await compile({ build: name }), `build ${name}`).toBeUndefined();
}

const other = (name: string): string => (name === 'a' ? 'b' : 'a');

const ORDERS = [
  ['a', 'b'],
  ['b', 'a'],
] as const;

const DROPS = ORDERS.flatMap(([first, last]) =>
  ['a', 'b'].flatMap((dropping) =>
    [false, true].map((allBuilds) => [first, last, dropping, allBuilds] as const)
  )
);

describe('a file which two builds write alike', () => {
  it.each(DROPS)('stays: %s, then %s, %s drops it, all builds %s', async (...parameters) => {
    const [first, last, dropping, allBuilds] = parameters;
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ a: {}, b: {} });
    await build(first);
    await build(last);
    const content = await read(SKILL);

    await configure({ [dropping]: { targets: 'github' }, [other(dropping)]: {} });
    expect(await compile(allBuilds ? { allBuilds } : { build: dropping })).toBeUndefined();

    expect(await read(SKILL)).toBe(content);
    expect(await usersOf()).toEqual([other(dropping)]);
    await build(dropping);
    expect(await compile({ allBuilds: true, check: true })).toBeUndefined();

    await configure({ a: { targets: 'github' }, b: { targets: 'github' } });
    expect(await compile({ allBuilds: true, check: true })).toBe(1);
    expect(existsSync(SKILL)).toBe(true);
    await build(other(dropping));
    expect(existsSync(SKILL)).toBe(false);
    expect(await usersOf()).toEqual([]);
  });

  it('has the same record in each order of the builds', async () => {
    const manifests: string[] = [];
    for (const order of ORDERS) {
      await enterDirectory();
      await entry('a', inline('Text.'));
      await configure({ a: {}, b: {} }, 'output:\n  markers: static\n');
      for (const name of [...order, ...order, order[0]]) {
        await build(name);
        manifests.push(name === order[0] ? '' : await read(MANIFEST));
      }
      manifests.push(await read(MANIFEST));
    }

    const written = manifests.filter(Boolean);
    expect(written).toHaveLength(6);
    expect(new Set(written).size).toBe(1);
    expect(await usersOf()).toEqual(['a', 'b']);
  });

  it('stays after a run which plans only a part of its files', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ a: { targets: 'claude, cline' }, b: {} });
    await build('a');
    await build('b');

    expect(await compile({ build: 'a', target: 'cline' })).toBeUndefined();
    expect(await compile({ build: 'a', resources: ['agents'] })).toBeUndefined();

    expect(await usersOf()).toEqual(['a', 'b']);
    expect(await usersOf('CLAUDE.md')).toEqual(['a', 'b']);
  });

  it('goes with the last build when the other one is gone', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ a: {}, b: {} });
    await build('a');
    await build('b');

    await configure({ a: { targets: 'github' } });
    await build('a');

    expect(existsSync(SKILL)).toBe(false);
  });

  it('stays for a build when the plain compile drops it, and the other way round', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ b: {} });
    await build('b');
    expect(await compile()).toBeUndefined();
    expect(await usersOf()).toEqual(['-', 'b']);

    await configure({ b: { targets: 'github' } });
    await build('b');
    expect(await usersOf()).toEqual(['-']);
    expect(existsSync(SKILL)).toBe(true);

    await configure({ b: {} });
    await build('b');
    const config = await read('promptscript.yaml');
    await write('promptscript.yaml', config.replace('- claude', '- github'));
    expect(await compile()).toBeUndefined();
    expect(await usersOf()).toEqual(['b']);
    expect(existsSync(SKILL)).toBe(true);
  });

  it('stays for another config', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({});
    await write('b.yaml', settings({}));
    expect(await compile({ config: 'b.yaml' })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect(await usersOf()).toEqual(['-', 'b.yaml']);

    await write('promptscript.yaml', settings({}).replace('- claude', '- github'));
    expect(await compile()).toBeUndefined();
    expect(await usersOf()).toEqual(['b.yaml']);
    expect(existsSync(SKILL)).toBe(true);
  });

  it('stays for both builds when their config gets a new name', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ a: {}, b: {} });
    await build('a');
    await build('b');
    await rm('promptscript.yaml');
    await write('promptscript.yml', settings({ a: { targets: 'github' }, b: {} }));

    await build('a');

    expect(await usersOf()).toEqual(['b']);
    expect(existsSync(SKILL)).toBe(true);
    await write(
      'promptscript.yml',
      settings({ a: { targets: 'github' }, b: { targets: 'github' } })
    );
    await build('b');
    expect(existsSync(SKILL)).toBe(false);
  });

  it.each(['a', 'b'])(
    'stays when --all-builds is the first run and only %s is known',
    async (owner) => {
      await enterDirectory();
      await entry('a', inline('Text.'));
      await configure({ a: {}, b: {} });
      await build(owner);
      expect(await usersOf()).toEqual([owner]);

      await configure({ [owner]: { targets: 'github' }, [other(owner)]: {} });
      expect(await compile({ allBuilds: true })).toBeUndefined();

      expect(existsSync(SKILL) && existsSync('CLAUDE.md')).toBe(true);
      expect(await usersOf()).toEqual([other(owner)]);
      expect(await compile({ allBuilds: true, check: true })).toBeUndefined();
    }
  );

  it('is known to a manifest without the other build after one compile of it', async () => {
    await enterDirectory();
    await entry('a', inline('Text.'));
    await configure({ a: {}, b: {} });
    await build('a');
    expect(await usersOf()).toEqual(['a']);
    expect(await compile({ build: 'b', check: true })).toBe(1);

    await configure({ a: { targets: 'github' }, b: {} });
    await build('b');
    await build('a');

    expect(existsSync(SKILL)).toBe(true);
  });
});

describe('a file which two builds write with other bytes', () => {
  const SOURCES = [
    ['two entries, only the marker differs', 'Text.', 'Text.', ''],
    ['two entries with other text', 'One.', 'Two.', ''],
    ['no markers', 'One.', 'Two.', NONE],
  ] as const;

  const CASES = SOURCES.flatMap((source) =>
    ORDERS.map(([first, last]) => ({ title: source[0], source, first, last }))
  );

  it.each(CASES)(
    '$title: stays when $last wrote last and drops it',
    async ({ source, first, last }) => {
      const [, textA, textB, output] = source;
      await enterDirectory();
      await entry('a', inline(textA));
      await entry('b', inline(textB));
      await configure({ a: { entry: 'a' }, b: { entry: 'b' } }, output);
      await build(first);
      const needed = await read(SKILL);
      await build(last);
      const lastBytes = await read(SKILL);
      expect(withoutTime(lastBytes)).not.toBe(withoutTime(needed));

      await entry(last);
      await build(last);

      expect(await read(SKILL)).toBe(lastBytes);
      expect(await usersOf()).toEqual([first]);
      // The bytes of the other build are no edit, so no --force is needed
      expect(await compile({ build: first, check: true })).toBe(1);
      await build(first);
      expect(withoutTime(await read(SKILL))).toBe(withoutTime(needed));

      await entry(first);
      await build(first);
      expect(existsSync(SKILL)).toBe(false);
    }
  );

  it.each(ORDERS)(
    '%s, %s: stays with --all-builds and gets the bytes of its build',
    async (...order) => {
      const [first, last] = order;
      await enterDirectory();
      await entry('a', inline('One.'));
      await entry('b', inline('Two.'));
      await configure({ a: { entry: 'a' }, b: { entry: 'b' } });
      await build(first);
      const needed = await read(SKILL);
      await build(last);

      await entry(last);
      expect(await compile({ allBuilds: true })).toBeUndefined();

      expect(withoutTime(await read(SKILL))).toBe(withoutTime(needed));
      expect(await usersOf()).toEqual([first]);
    }
  );

  it('is still seen as edited after one build dropped it', async () => {
    await enterDirectory();
    await entry('a', '');
    await entry('b', '');
    const skill = (text: string): Promise<void> =>
      write(
        '.promptscript/skills/s/SKILL.md',
        `---\nname: s\ndescription: Skill\nreferences:\n  - references/r.md\n---\n\n${text}\n`
      );
    await skill('Text.');
    await write('.promptscript/skills/s/references/r.md', 'Reference.\n');
    await configure({ a: {}, b: {} }, NONE);
    await build('a');
    await build('b');
    await write(RESOURCE, 'Mine.\n');

    await configure({ a: {}, b: { targets: 'github' } }, NONE);
    await build('b');
    expect(await usersOf(RESOURCE)).toEqual(['a']);
    expect(await compile({ build: 'a' })).toBe(1);
    expect(await read(RESOURCE)).toBe('Mine.\n');

    await configure({ a: { targets: 'github' }, b: { targets: 'github' } }, NONE);
    vi.mocked(console.log).mockClear();
    await build('a');
    expect(await read(RESOURCE)).toBe('Mine.\n');
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('Kept stale');
    await rm(RESOURCE);
  });
});

/** The content without the generation time of the marker. */
function withoutTime(content: string): string {
  return content.replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/, 'TIME');
}
