import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { rename, rm, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { diffCommand } from '../commands/diff.js';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';

useCompileHooks();

const settings = (entry: string, target: string, extra = ''): string =>
  `id: t\nsyntax: '1.6.0'\ninput:\n  entry: .promptscript/${entry}.prs\n` +
  `targets:\n  - ${target}\nincludePromptScriptSkill: false\n${extra}`;

const source = (blocks: string): string =>
  `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Text.""" }\n${blocks}\n`;

const agent = (name: string): string =>
  `@agents { agent-${name}: { description: "Agent" content: """Text.""" } }`;

/** Two sources, each compiled by a config and by a build into the same directory. */
async function createProject(target: string, a: string, b: string): Promise<void> {
  await enterDirectory();
  const build = 'builds:\n  b:\n    entry: .promptscript/b.prs\n';
  await write('promptscript.yaml', settings('a', target, build));
  await write('b.yaml', settings('b', target));
  await write('.promptscript/a.prs', source(a));
  await write('.promptscript/b.prs', source(b));
}

const CODEX = 'codex:\n      version: full';

const SHARED = [
  {
    file: '.codex/agents/agent-a.toml',
    target: CODEX,
    a: agent('a'),
    b: agent('b'),
  },
  {
    file: '.codex/config.toml',
    target: CODEX,
    a: '@mcpServers { srv: { transport: "stdio" command: ["srv"] } }',
    b: agent('b'),
  },
  {
    file: '.gemini/commands/a.toml',
    target: 'gemini:\n      version: full',
    a: '@shortcuts { "/a": { description: "Command" content: """One.\nTwo.""" } }',
    b: '@shortcuts { "/b": { description: "Command" content: """One.\nTwo.""" } }',
  },
  {
    file: '.factory/rules/standards/a.md',
    target: 'factory:\n      version: full\n      rulesMode: split',
    a: '@standards { a: ["One"] }',
    b: '@standards { b: ["One"] }',
  },
  {
    file: 'promptscript-out/a.json',
    target: 'bundle:\n      output: promptscript-out/index.json',
    a: '@prompts { a: { description: "A" user: "A." } }',
    b: '@prompts { b: { description: "B" user: "B." } }',
  },
];

describe('files which another config or build wrote into a managed directory', () => {
  it.each(SHARED)('stay: $file', async ({ file, target, a, b }) => {
    await createProject(target, a, b);
    expect(await compile()).toBeUndefined();
    expect(existsSync(file)).toBe(true);

    for (const run of [{ config: 'b.yaml' }, { build: 'b' }]) {
      expect(await compile(run)).toBeUndefined();
      expect(existsSync(file)).toBe(true);
    }

    vi.mocked(console.log).mockClear();
    await diffCommand({ format: 'json', build: 'b' });
    const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
      changes: { path: string; kind: string }[];
    };
    expect(report.changes.filter(({ kind }) => kind === 'removed')).toEqual([]);
    // Its own config still removes it
    await write('.promptscript/a.prs', source(b));
    expect(await compile()).toBeUndefined();
    expect(existsSync(file)).toBe(false);
  });
});

const removedIn = async (options: Parameters<typeof diffCommand>[0]): Promise<string[]> => {
  vi.mocked(console.log).mockClear();
  await diffCommand({ ...options, format: 'json' });
  const report = JSON.parse(String(vi.mocked(console.log).mock.calls[0]?.[0])) as {
    changes: { path: string; kind: string }[];
  };
  return report.changes.filter(({ kind }) => kind === 'removed').map(({ path }) => path);
};

const recordedOwners = async (): Promise<Record<string, string>> => {
  interface User {
    project?: string;
    build?: string;
  }
  const { files } = JSON.parse(await read('.promptscript-generated.json')) as {
    files: Record<string, User & { also?: User[] }>;
  };
  return Object.fromEntries(
    Object.entries(files).map(([path, entry]) => [
      path,
      [entry, ...(entry.also ?? [])].map((user) => `${user.project} ${user.build}`).join(', '),
    ])
  );
};

const printed = (): string => vi.mocked(console.log).mock.calls.flat().join('\n');

describe('files of a config or build which is gone', () => {
  const FILE = '.codex/agents/agent-b.toml';
  const buildOf = (name: string): string => `builds:\n  ${name}:\n    entry: .promptscript/b.prs\n`;

  async function compileBuild(): Promise<void> {
    await createProject(CODEX, agent('a'), agent('b'));
    expect(await compile()).toBeUndefined();
    expect(await compile({ build: 'b' })).toBeUndefined();
    expect(existsSync(FILE)).toBe(true);
  }

  it('go with their build when it has a new name', async () => {
    await compileBuild();
    await write('promptscript.yaml', settings('a', CODEX, buildOf('web')));
    expect(await compile({ build: 'web' })).toBeUndefined();
    expect((await recordedOwners())[FILE]).toBe('undefined web');
    await write('.promptscript/b.prs', source(''));

    expect(await removedIn({ build: 'web' })).toEqual([FILE]);
    expect(await compile({ build: 'web' })).toBeUndefined();

    expect(existsSync(FILE)).toBe(false);
    expect(existsSync('.codex/agents/agent-a.toml')).toBe(true);
    expect(await recordedOwners()).not.toHaveProperty([FILE]);
    expect(await compile({ build: 'web', check: true })).toBeUndefined();
  });

  it('go with their config when it has a new name', async () => {
    await createProject(CODEX, agent('a'), agent('b'));
    expect(await compile()).toBeUndefined();
    expect(await compile({ config: 'b.yaml' })).toBeUndefined();
    await rename('b.yaml', 'web.yaml');
    expect(await compile({ config: 'web.yaml' })).toBeUndefined();
    expect((await recordedOwners())[FILE]).toBe('web.yaml undefined');
    await write('.promptscript/b.prs', source(''));

    expect(await compile({ config: 'web.yaml' })).toBeUndefined();

    expect(existsSync(FILE)).toBe(false);
    expect(existsSync('.codex/agents/agent-a.toml')).toBe(true);
  });

  it('go when the default compile wrote the same files', async () => {
    const server = '@mcpServers { srv: { transport: "stdio" command: ["srv"] } }';
    await createProject(CODEX, '', `${agent('b')}\n${server}`);
    await write('promptscript.yaml', settings('b', CODEX, buildOf('b')));
    expect(await compile({ build: 'b' })).toBeUndefined();
    expect(await compile()).toBeUndefined();
    expect((await recordedOwners())[FILE]).toBe('undefined undefined, undefined b');
    await write('promptscript.yaml', settings('b', CODEX));
    await write('.promptscript/b.prs', source(''));

    expect((await removedIn({})).sort()).toEqual([FILE, '.codex/config.toml']);
    expect(await compile()).toBeUndefined();

    expect(existsSync(FILE) || existsSync('.codex/config.toml')).toBe(false);
    expect(Object.keys(await recordedOwners())).toEqual(['AGENTS.md']);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it.each([FILE, '.codex/config.toml'])('stay with a warning when edited: %s', async (file) => {
    const skills = '@skills { skill-b: { description: "Skill" content: """Text.""" } }';
    const server = '@mcpServers { srv: { transport: "stdio" command: ["srv"] } }';
    await createProject(CODEX, agent('a'), `${agent('b')}\n${server}\n${skills}`);
    expect(await compile({ build: 'b' })).toBeUndefined();
    const edited = `${await read(file)}# mine\n`;
    await write(file, edited);
    const skill = '.agents/skills/skill-b/SKILL.md';
    await write(skill, `${await read(skill)}mine\n`);
    await write('promptscript.yaml', settings('a', CODEX));

    expect(await removedIn({})).not.toContain(file);
    vi.mocked(console.log).mockClear();
    expect(await compile()).toBeUndefined();

    expect(await read(file)).toBe(edited);
    expect(await read(skill)).toContain('mine');
    expect(printed()).toContain(`${join(file)}: it was edited after PromptScript wrote it`);
  });

  it('leave the manifest when they were deleted by hand', async () => {
    await compileBuild();
    await write('promptscript.yaml', settings('a', CODEX));
    await rm(FILE);

    expect(await compile()).toBeUndefined();

    expect(await recordedOwners()).not.toHaveProperty([FILE]);
    expect(await compile({ check: true })).toBeUndefined();
  });

  it('stay while a run compiles another target', async () => {
    await compileBuild();
    await write(
      'promptscript.yaml',
      `${settings('a', CODEX)}`.replace(CODEX, `${CODEX}\n  - claude`)
    );

    expect(await compile({ target: 'claude' })).toBeUndefined();
    expect(existsSync(FILE)).toBe(true);
    expect(await compile({ target: 'codex' })).toBeUndefined();

    expect(existsSync(FILE)).toBe(false);
  });

  it.each([
    ['a config which cannot be read', 'b.yaml', (): Promise<void> => write('b.yaml', ': [')],
    ['a config in another case', 'b.yaml', (): Promise<void> => rename('b.yaml', 'B.YAML')],
    [
      'a broken link',
      'b.yaml',
      async (): Promise<void> => {
        await rm('b.yaml');
        await symlink('missing.yaml', 'b.yaml');
      },
    ],
  ])('do not count as such for %s', async (_, config, change) => {
    await createProject(CODEX, agent('a'), agent('b'));
    expect(await compile({ config })).toBeUndefined();
    await change();

    expect(await removedIn({})).toEqual([]);
    expect(await compile()).toBeUndefined();

    expect(existsSync(FILE)).toBe(true);
    expect((await recordedOwners())[FILE]).toBe('b.yaml undefined');
  });

  it('do not count as such for a build of another config', async () => {
    await createProject(CODEX, agent('a'), agent('b'));
    await write('b.yaml', settings('a', CODEX, buildOf('other')));
    expect(await compile({ config: 'b.yaml', build: 'other' })).toBeUndefined();

    expect(await compile()).toBeUndefined();
    expect(await compile({ build: 'b' })).toBeUndefined();
    expect(await compile({ config: 'b.yaml' })).toBeUndefined();

    expect((await recordedOwners())[FILE]).toBe('undefined b, b.yaml other');
    expect(existsSync(FILE)).toBe(true);
  });

  it('stay without a name in the manifest while another config is known', async () => {
    await createProject(CODEX, agent('a'), agent('b'));
    await write('c.yaml', settings('b', CODEX));
    await rename('promptscript.yaml', 'a.yaml');
    for (const config of ['a.yaml', 'c.yaml', 'b.yaml']) {
      expect(await compile({ config })).toBeUndefined();
    }
    const manifest = JSON.parse(await read('.promptscript-generated.json')) as {
      files: Record<string, { project?: string }>;
    };
    delete manifest.files['.codex/agents/agent-a.toml']!.project;
    await write('.promptscript-generated.json', JSON.stringify(manifest));

    expect(await compile({ config: 'b.yaml' })).toBeUndefined();
    expect(existsSync('.codex/agents/agent-a.toml')).toBe(true);
    expect(await compile({ config: 'a.yaml' })).toBeUndefined();

    expect((await recordedOwners())['.codex/agents/agent-a.toml']).toBe('a.yaml undefined');
  });

  it.each([
    ['promptscript.yaml', 'b.yaml'],
    ['b.yaml', 'promptscript.yaml'],
  ])('do not include those of a live one: %s, %s', async (first, second) => {
    await createProject(CODEX, agent('a'), agent('b'));

    for (const config of [first, second, first, second]) {
      expect(await compile({ config })).toBeUndefined();
    }

    expect(existsSync('.codex/agents/agent-a.toml') && existsSync(FILE)).toBe(true);
    const owners = await recordedOwners();
    expect(owners['.codex/agents/agent-a.toml']).toBe('undefined undefined');
    expect(owners[FILE]).toBe('b.yaml undefined');
  });
});

describe('config files with the usual names side by side', () => {
  it.each([
    ['promptscript.yaml', 'promptscript.yml'],
    ['promptscript.yml', '.promptscriptrc.yaml'],
  ])('%s and %s keep the files of each other', async (first, second) => {
    await enterDirectory();
    await write('.promptscript/a.prs', source(''));
    await write(first, settings('a', 'claude'));
    expect(await compile()).toBeUndefined();
    await write(second, settings('a', 'cline'));

    expect(await compile({ config: second })).toBeUndefined();
    expect(existsSync('CLAUDE.md')).toBe(true);
    expect(await compile({ config: first })).toBeUndefined();

    expect(existsSync('.clinerules')).toBe(true);
    for (const config of [first, second]) {
      expect(await compile({ config, check: true })).toBeUndefined();
    }
  });

  it.each([
    ['promptscript.yaml', 'promptscript.yml'],
    ['promptscript.yml', 'promptscript.yaml'],
    ['promptscript.yml', '.promptscriptrc.yml'],
  ])('%s renamed to %s takes its files over', async (before, after) => {
    await enterDirectory();
    await write('.promptscript/a.prs', source(''));
    await write(before, settings('a', 'cline'));
    expect(await compile()).toBeUndefined();
    await rm(before);
    await write(after, settings('a', 'claude'));

    expect(await compile()).toBeUndefined();

    expect(existsSync('.clinerules')).toBe(false);
    expect(await compile({ check: true })).toBeUndefined();
  });
});
