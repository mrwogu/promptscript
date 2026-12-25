import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { parse as parseToml } from 'smol-toml';
import { compile, enterDirectory, read, useCompileHooks, write } from './skill-compile-harness.js';
import { diffCommand } from '../commands/diff.js';

const CONFIG = '.codex/config.toml';
const AGENT = '.codex/agents/a.toml';
const COMMAND = '.gemini/commands/t.toml';

async function createProject(output: string, targets = ['codex']): Promise<void> {
  await enterDirectory();
  await write(
    'promptscript.yaml',
    `id: t\nsyntax: '1.6.0'\ntargets:\n${targets.map((name) => `  - ${name}\n`).join('')}` +
      `includePromptScriptSkill: false\noutput:\n${output}`
  );
}

function project(server?: string, text = 'one'): Promise<void> {
  const servers = server
    ? `@mcpServers { ${server}: { transport: "stdio" command: ["${server}"] } }\n`
    : '';
  return write(
    '.promptscript/project.prs',
    `@meta { id: "t" syntax: "1.6.0" }\n@identity { """Tester.""" }\n${servers}` +
      `@agents { a: { description: "d" content: """${text}""" } }\n` +
      `@shortcuts { "/t": { prompt: true content: """${text}""" } }\n`
  );
}

const addOwnServer = async (): Promise<void> =>
  write(CONFIG, `${await read(CONFIG)}\n[mcp_servers.mine]\ncommand = "x"\n`);

const errors = (): string => vi.mocked(console.error).mock.calls.flat().join('\n');

useCompileHooks();

describe.each([
  '  markers: none\n',
  '  markers: static\n',
  '  markers: static\n  manifest: true\n',
  '  markers: timestamp\n',
])('the Codex config.toml with output %j', (output) => {
  it('is rewritten and removed while nobody edits it', async () => {
    await createProject(output);
    await project('first');
    expect(await compile()).toBeUndefined();
    expect(await compile()).toBeUndefined();

    await project('second');
    expect(await compile()).toBeUndefined();
    expect(await read(CONFIG)).toContain('[mcp_servers.second]');

    await project();
    expect(await compile()).toBeUndefined();
    expect(existsSync(CONFIG)).toBe(false);
  });

  it('is not overwritten once the user adds a server, and the message names it', async () => {
    await createProject(output);
    await project('first');
    await compile();
    await addOwnServer();

    expect(await compile()).toBe(1);
    await project('second');
    expect(await compile()).toBe(1);

    expect(errors()).toContain('mcp_servers.mine');
    expect(await read(CONFIG)).toContain('[mcp_servers.mine]');
  });

  it('stays when the user edited it and the servers are dropped', async () => {
    await createProject(output);
    await project('first');
    await compile();
    await addOwnServer();
    await project();

    expect(await compile()).toBeUndefined();

    expect(await read(CONFIG)).toContain('[mcp_servers.mine]');
  });

  it('is replaced with --force', async () => {
    await createProject(output);
    await project('first');
    await compile();
    await addOwnServer();

    expect(await compile({ force: true })).toBeUndefined();

    expect(await read(CONFIG)).not.toContain('mine');
  });
});

describe('an edited config.toml which the manifest lists', () => {
  it('is warned about once when the servers are dropped', async () => {
    await createProject('  markers: static\n  manifest: true\n');
    await project('first');
    await compile();
    await addOwnServer();
    await project();
    vi.mocked(console.log).mockClear();

    await compile();

    const lines = vi.mocked(console.log).mock.calls.map((call) => call.join(' '));
    expect(lines.filter((line) => line.includes('edited after'))).toHaveLength(1);
  });
});

describe('a config.toml merged with settings of the user', () => {
  it('is not listed as generated in the manifest', async () => {
    await createProject('  markers: none\n');
    await write(
      'promptscript.yaml',
      `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n      maxThreads: 4\n` +
        `includePromptScriptSkill: false\noutput:\n  markers: none\n`
    );
    await project();
    await write(CONFIG, 'model = "x"\n\n[[hooks.stop]]\nid = "a"\ncommand = ["b"]\n');

    expect(await compile()).toBeUndefined();

    expect(await read('.promptscript-generated.json').catch(() => '')).not.toContain(CONFIG);
    expect(await read(CONFIG)).toContain('model = "x"');
  });
});

describe('generated agent and command files with markers none', () => {
  it('are rewritten and removed by the manifest', async () => {
    await createProject('  markers: none\n', ['codex', 'gemini']);
    await project(undefined, 'one');
    await compile();

    await project(undefined, 'two');
    expect(await compile()).toBeUndefined();

    expect(await read(AGENT)).toContain('two');
    expect(await read(COMMAND)).toContain('two');
  });
});

describe('a hand-written config.toml equal to the output, with markers none', () => {
  it('is not listed, so it is not removed with the servers', async () => {
    await createProject('  markers: none\n');
    await project('first');
    await write(CONFIG, '[mcp_servers.first]\ncommand = "first"\n');
    expect(await compile()).toBeUndefined();
    await project();

    expect(await compile()).toBeUndefined();

    expect(await read(CONFIG)).toContain('[mcp_servers.first]');
  });
});

describe('a generated config.toml with CRLF line endings, listed in the manifest', () => {
  it('is reported as removed, not as edited, and removed', async () => {
    await createProject('  markers: static\n  manifest: true\n');
    await project('first');
    await compile();
    await write(CONFIG, (await read(CONFIG)).replaceAll('\n', '\r\n'));
    await project();
    vi.mocked(console.log).mockClear();

    await compile({ dryRun: true });
    const lines = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(await compile()).toBeUndefined();

    expect(lines).toContain('config.toml');
    expect(lines).not.toContain('edited after');
    expect(existsSync(CONFIG)).toBe(false);
  });
});

describe('a listed config.toml without a header and with CRLF', () => {
  it('is removed with the servers', async () => {
    await createProject('  markers: none\n');
    await project('first');
    await compile();
    await write(CONFIG, (await read(CONFIG)).replaceAll('\n', '\r\n'));
    await project();

    expect(await compile()).toBeUndefined();

    expect(existsSync(CONFIG)).toBe(false);
  });
});

describe.each([AGENT, COMMAND])('the generated file %s', (path) => {
  const marker = /^# promptscript-generated: .*\n/;

  async function compiled(): Promise<string> {
    await createProject('  markers: static\n', ['codex', 'gemini']);
    await project(undefined, 'one');
    expect(await compile()).toBeUndefined();
    return read(path);
  }

  it('has the marker, so it is rewritten and removed', async () => {
    expect(await compiled()).toMatch(marker);
    await project(undefined, 'two');

    expect(await compile()).toBeUndefined();

    expect(await read(path)).toContain('two');
    await write(
      '.promptscript/project.prs',
      '@meta { id: "t" syntax: "1.6.0" }\n' +
        '@agents { b: { description: "d" content: """x""" } }\n' +
        '@shortcuts { "/u": { prompt: true content: """x""" } }\n'
    );
    expect(await compile()).toBeUndefined();
    expect(existsSync(path)).toBe(false);
  });

  it('is taken over when an older release wrote exactly this content', async () => {
    const content = await compiled();
    await write(path, content.replace(marker, ''));

    expect(await compile()).toBeUndefined();

    expect(await read(path)).toBe(content);
  });

  it('is removed when the last one is dropped', async () => {
    await compiled();
    await write('.promptscript/project.prs', '@meta { id: "t" syntax: "1.6.0" }\n');

    expect(await compile()).toBeUndefined();

    expect(existsSync(path)).toBe(false);
  });

  it('is not overwritten without markers when line 1 is all that differs', async () => {
    await createProject('  markers: none\n', ['codex', 'gemini']);
    await project(undefined, 'one');
    expect(await compile()).toBeUndefined();
    const content = await read(path);
    const own = content.slice(content.indexOf('\n') + 1);
    await write(path, own);

    expect(await compile()).toBe(1);

    expect(await read(path)).toBe(own);
  });

  it('is refused when it was written by hand', async () => {
    const own = (await compiled()).replace(marker, '').replace('one', 'mine');
    await write(path, own);

    expect(await compile()).toBe(1);

    expect(await read(path)).toBe(own);
  });
});

describe('the compile after a merge into a config.toml of the user', () => {
  const HOOKS =
    '[[hooks.PreToolUse]]\nmatcher = "Bash"\n\n[[hooks.PreToolUse.hooks]]\n' +
    'type = "command"\ncommand = "echo # promptscript-generated:a"\n';
  const USER = '[features]\nweb_search = true\n';

  async function limits(maxThreads: number): Promise<void> {
    await write(
      'promptscript.yaml',
      `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n      maxThreads: ${maxThreads}\n` +
        'includePromptScriptSkill: false\noutput:\n  markers: static\n'
    );
  }

  async function merged(existing: string): Promise<string> {
    await enterDirectory();
    await limits(4);
    await project();
    await write(CONFIG, existing);
    expect(await compile()).toBeUndefined();
    return read(CONFIG);
  }

  it.each([
    ['LF', `${USER}\n${HOOKS}`],
    ['CRLF', `${USER}\n${HOOKS}`.replaceAll('\n', '\r\n')],
  ])('finds nothing to change with %s', async (_name, existing) => {
    const content = await merged(existing);
    vi.mocked(console.log).mockClear();

    expect(await compile({ dryRun: true })).toBeUndefined();
    expect(await compile()).toBeUndefined();

    expect(await read(CONFIG)).toBe(content);
    const lines = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(lines).not.toMatch(/Would overwrite.*config\.toml|Would conflict/);
  });

  it('merges a changed setting and keeps what the user has', async () => {
    await merged(`${USER}\n${HOOKS}`);
    await limits(9);

    expect(await compile()).toBeUndefined();

    const content = await read(CONFIG);
    expect(content).toContain('max_threads = 9');
    expect(content).not.toContain('max_threads = 4');
    expect(content).toContain('web_search = true');
  });

  it('does not take over a setting which the user wrote', async () => {
    await enterDirectory();
    await limits(4);
    await project();
    const own = `[agents]\nmax_threads = 4\n\n${USER}`;
    await write(CONFIG, own);

    expect(await compile()).toBeUndefined();
    await limits(9);
    expect(await compile()).toBe(1);

    expect(await read(CONFIG)).toBe(own);
  });

  it('refuses a file of the user which lacks the setting', async () => {
    await enterDirectory();
    await limits(4);
    await project();
    await write(CONFIG, USER);

    expect(await compile()).toBe(1);

    expect(await read(CONFIG)).toBe(USER);
  });
});

describe('a merged limit which the config no longer has', () => {
  it('is removed, and the rest of the file stays', async () => {
    await enterDirectory();
    const yaml = (limit: string): Promise<void> =>
      write(
        'promptscript.yaml',
        `id: t\nsyntax: '1.6.0'\ntargets:\n  - ${limit}\n` +
          'includePromptScriptSkill: false\noutput:\n  markers: static\n'
      );
    await yaml('codex:\n      maxThreads: 4');
    await project();
    await write(
      CONFIG,
      '[features]\nweb_search = true\n\n[[hooks.PreToolUse]]\n\n[[hooks.PreToolUse.hooks]]\n' +
        'type = "command"\ncommand = "echo # promptscript-generated:a"\n'
    );
    expect(await compile()).toBeUndefined();
    await yaml('codex');
    vi.mocked(console.log).mockClear();

    expect(await compile({ dryRun: true })).toBeUndefined();
    const lines = vi.mocked(console.log).mock.calls.flat().join('\n');
    expect(await compile()).toBeUndefined();

    expect(lines).toContain('config.toml');
    expect(await read(CONFIG)).toBe('[features]\nweb_search = true\n');
  });
});

describe('prs diff after a merged limit left the config', () => {
  it.each(['static', 'none'])('agrees with compile with markers %s', async (markers) => {
    const yaml = (limit: string): Promise<void> =>
      write(
        'promptscript.yaml',
        `id: t\nsyntax: '1.6.0'\ntargets:\n  - ${limit}\n` +
          `includePromptScriptSkill: false\noutput:\n  markers: ${markers}\n`
      );
    await enterDirectory();
    await yaml('codex:\n      maxThreads: 4');
    await project();
    await write(
      CONFIG,
      'model = "x"\n\n[[hooks.PreToolUse]]\n\n[[hooks.PreToolUse.hooks]]\n' +
        'type = "command"\ncommand = "echo # promptscript-generated:a"\n'
    );
    expect(await compile()).toBeUndefined();
    await yaml('codex');
    vi.mocked(console.log).mockClear();

    await diffCommand({ pager: false });
    const text = vi.mocked(console.log).mock.calls.flat().join('\n');
    process.exitCode = undefined;
    await diffCommand({ check: true, pager: false });
    const outdated = process.exitCode;
    process.exitCode = undefined;

    expect(text).not.toContain('up to date');
    expect(outdated).toBe(1);
    expect(await compile()).toBeUndefined();
    vi.mocked(console.log).mockClear();
    await diffCommand({ check: true, pager: false });
    expect(process.exitCode).toBeUndefined();
    expect(vi.mocked(console.log).mock.calls.flat().join('\n')).toContain('up to date');
  });
});

const MARK = ' # set by PromptScript';
const OLD_HOOKS =
  '[[hooks.PreToolUse]]\nmatcher = "Bash"\n\n[[hooks.PreToolUse.hooks]]\n' +
  'type = "command"\ncommand = "echo # promptscript-generated:a"\n';

describe.each(['static', 'none'])('compiles one after another with markers %s', (markers) => {
  it.each([
    ['only our lines', `[agents]\nmax_threads = 4${MARK}\n`],
    ['only the lines of the user', '[agents]\nmax_threads = 4\n'],
    ['both', `model = "x"\n\n[agents]\nmax_threads = 4${MARK}\n`],
  ])('stay settled with %s, with and without old hooks', async (_name, own) => {
    for (const existing of [own, `${own}\n${OLD_HOOKS}`]) {
      await enterDirectory();
      await write(
        'promptscript.yaml',
        `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n      maxThreads: 4\n` +
          `includePromptScriptSkill: false\noutput:\n  markers: ${markers}\n`
      );
      await project();
      await write(CONFIG, existing);
      const contents: string[] = [];

      for (let run = 0; run < 3; run += 1) {
        expect(await compile()).toBeUndefined();
        process.exitCode = undefined;
        await diffCommand({ check: true, pager: false });
        expect(process.exitCode).toBeUndefined();
        contents.push(await read(CONFIG));
      }

      expect(contents[1]).toBe(contents[0]);
      expect(contents[2]).toBe(contents[0]);
      expect(contents[0]).toContain('max_threads = 4');
    }
  });
});

describe('a generated config.toml which is left with one limit less', () => {
  it.each(['static', 'none'])('is written again with markers %s', async (markers) => {
    const yaml = (limits: string): Promise<void> =>
      write(
        'promptscript.yaml',
        `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n${limits}` +
          `includePromptScriptSkill: false\noutput:\n  markers: ${markers}\n`
      );
    await enterDirectory();
    await yaml('      maxThreads: 4\n      maxDepth: 2\n');
    await project();
    expect(await compile()).toBeUndefined();
    await yaml('      maxThreads: 4\n');

    expect(await compile()).toBeUndefined();

    expect(await read(CONFIG)).toContain('max_threads = 4');
    expect(await read(CONFIG)).not.toContain('max_depth');
  });
});

describe('a configured header and the TOML outputs', () => {
  it('stays out of config.toml, which is written again after a change', async () => {
    await createProject('  header: Do not touch.\n');
    await project('first');
    expect(await compile()).toBeUndefined();
    await project('second');

    expect(await compile()).toBeUndefined();

    const content = await read(CONFIG);
    expect(parseToml(content)).toHaveProperty('mcp_servers.second');
    expect(content).not.toContain('Do not touch.');
  });
});

describe.each([AGENT, COMMAND])('a configured header and %s', (file) => {
  const header = (): Promise<void> =>
    createProject('  markers: static\n  header: Do not touch.\n', ['codex', 'gemini']);

  it('stays out of the file, which is written again after a change', async () => {
    await header();
    await project(undefined, 'one');
    expect(await compile()).toBeUndefined();
    await project(undefined, 'two');

    expect(await compile()).toBeUndefined();

    const content = await read(file);
    expect(parseToml(content)).toBeDefined();
    expect(content).toContain('two');
    expect(content).not.toContain('Do not touch.');
  });

  it('is taken over from an earlier release, which wrote neither marker nor header', async () => {
    await header();
    await project();
    await compile();
    const marked = await read(file);
    await write(file, marked.slice(marked.indexOf('\n') + 1));

    expect(await compile()).toBeUndefined();

    expect(await read(file)).toBe(marked);
  });
});
