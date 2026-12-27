import { describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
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

  it.each([
    ['--force', { force: true }, ''],
    ['output.overwrite', {}, '  overwrite: true\n'],
  ])('replaces the whole file with %s', async (_name, options, output) => {
    await merged(`${USER}\n${HOOKS}`);
    await limits(9);
    await write('promptscript.yaml', `${await read('promptscript.yaml')}${output}`);

    expect(await compile(options)).toBeUndefined();

    const content = await read(CONFIG);
    expect(content).toContain('max_threads = 9');
    expect(content).not.toContain('web_search');
    expect(content).not.toContain('set by PromptScript');
  });

  it('moves the limit which 1.29.1 merged at the top into [agents]', async () => {
    const content = await merged(`max_threads = 4\n\n${USER}`);

    expect(parseToml(content)).toEqual({
      features: { web_search: true },
      agents: { max_threads: 4 },
    });
    await limits(9);
    expect(await compile()).toBeUndefined();
    expect(await read(CONFIG)).toContain('max_threads = 9');
  });

  it('does not take over a setting which the user wrote', async () => {
    await enterDirectory();
    await limits(4);
    await project();
    const own = `[agents] # mine\nmax_threads = 4\n\n${USER}`;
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

describe('a config.toml of 1.29.1 which held only settings', () => {
  const yaml = (options: string): Promise<void> =>
    write(
      'promptscript.yaml',
      `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n${options}` +
        'includePromptScriptSkill: false\noutput:\n  markers: static\n'
    );

  it('is written again with the limits under [agents]', async () => {
    await enterDirectory();
    await yaml('      maxThreads: 4\n      agentsFile: A.md\n');
    await project('one');
    await write(CONFIG, 'max_threads = 4\nagents_file = "A.md"\n');

    expect(await compile()).toBeUndefined();

    expect(parseToml(await read(CONFIG))).toEqual({
      agents: { max_threads: 4 },
      mcp_servers: { one: { command: 'one' } },
    });
  });

  it.each([
    ['A.md', false],
    ['B.md', true],
  ])('is removed with only agentsFile when it holds the value: %s', async (written, stays) => {
    await enterDirectory();
    await yaml('      agentsFile: A.md\n');
    await project();
    await write(CONFIG, `agents_file = "${written}"\n`);

    expect(await compile()).toBeUndefined();

    expect(existsSync(CONFIG)).toBe(stays);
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

describe('prs diff follows the overwrite rule of compile', () => {
  const MERGED = 'model = "x"\n\n[agents]\nmax_threads = 4 # set by PromptScript\n';
  const logged = (): string => vi.mocked(console.log).mock.calls.flat().join('\n');

  async function mixedProject(output = ''): Promise<void> {
    await enterDirectory();
    await write(
      'promptscript.yaml',
      `id: t\nsyntax: '1.6.0'\ntargets:\n  - codex:\n      maxThreads: 4\n` +
        `includePromptScriptSkill: false\noutput:\n  markers: static\n${output}`
    );
    await project();
    await write(CONFIG, MERGED);
  }

  async function changes(): Promise<Record<string, string>> {
    vi.mocked(console.log).mockClear();
    await diffCommand({ format: 'json' });
    const report = JSON.parse(logged()) as {
      changes: { path: string; kind: string; ownership: string }[];
    };
    return Object.fromEntries(report.changes.map((c) => [c.path, `${c.kind} ${c.ownership}`]));
  }

  async function check(): Promise<{ code: unknown; text: string }> {
    vi.mocked(console.log).mockClear();
    vi.mocked(console.error).mockClear();
    process.exitCode = undefined;
    await diffCommand({ check: true, pager: false });
    const code = process.exitCode;
    process.exitCode = undefined;
    return { code, text: `${logged()}\n${errors()}` };
  }

  it('keeps the merge without output.overwrite', async () => {
    await mixedProject();
    expect(await compile()).toBeUndefined();

    expect(await changes()).toEqual({});
    expect((await check()).code).toBeUndefined();
    expect(await read(CONFIG)).toBe(MERGED);

    await write('AGENTS.md', 'mine\n');
    expect(await changes()).toEqual({ 'AGENTS.md': 'user-owned user' });
    expect((await check()).text).toContain('prs compile does not overwrite 1');
    expect(await compile()).toBe(1);
  });

  it('shows what compile replaces with output.overwrite', async () => {
    await mixedProject('  overwrite: true\n');
    await write('AGENTS.md', 'mine\n');

    expect(await changes()).toMatchObject({
      [CONFIG]: 'changed user',
      'AGENTS.md': 'changed user',
    });
    const { code, text } = await check();
    expect(code).toBe(1);
    expect(text).toContain('- model = "x"');
    expect(text).not.toContain('prs compile does not overwrite');

    expect(await compile()).toBeUndefined();
    expect(await read(CONFIG)).not.toContain('model');
    expect(await changes()).toEqual({});
    expect((await check()).code).toBeUndefined();
  });

  it('does not say that a file without its marker is kept with output.overwrite', async () => {
    await mixedProject('  overwrite: true\n');
    await compile();
    await write('AGENTS.md', (await read('AGENTS.md')).replace(/^<!--.*-->\n+/, ''));

    const { code, text } = await check();

    expect(code).toBe(1);
    expect(text).not.toContain('is not overwritten');
  });

  it.each([
    ['--force', { force: true }, ''],
    ['output.overwrite', {}, '  overwrite: true\n'],
  ])('compile --dry-run says that it overwrites with %s', async (_name, options, output) => {
    await mixedProject(output);

    expect(await compile({ ...options, dryRun: true })).toBeUndefined();

    expect(logged()).toMatch(/Would overwrite: .*config\.toml/);
    expect(logged()).not.toContain('Would conflict');
    expect(await read(CONFIG)).toBe(MERGED);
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

  it('is removed without a file of the user next to it', async () => {
    await compiled();
    const own = `${dirname(path)}/mine.toml`;
    await write(own, 'name = "mine"\n');
    await write('.promptscript/project.prs', '@meta { id: "t" syntax: "1.6.0" }\n');

    expect(await compile()).toBeUndefined();

    expect(existsSync(path)).toBe(false);
    expect(await read(own)).toBe('name = "mine"\n');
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

/** Files as PromptScript 1.29.1 wrote them, and the source which gave them. */
describe('the first compile after an upgrade from 1.29.1', () => {
  const PROJECT = `@meta { id: "t" syntax: "1.6.0" }
@identity { """Tester.""" }
@shortcuts {
  "/c": { prompt: true description: "Run c" content: """match \\d here""" }
}
@agents {
  a: { description: "An agent" content: """Say "x" and
match \\d here.""" }
}
@mcpServers {
  one: { transport: "stdio" command: ["npx", "-y", "srv"] }
  two: { transport: "stdio" command: ["solo"] }
}
`;
  const OLD: Array<[string, string, string]> = [
    [
      'openhands',
      '.openhands/mcp_config.toml',
      '[mcp_servers.one]\ncommand = ["npx", "-y", "srv"]\n\n[mcp_servers.two]\ncommand = ["solo"]\n',
    ],
    [
      'codex',
      AGENT,
      'name = "a"\ndescription = "An agent"\ndeveloper_instructions = """\nSay "x" and\nmatch \\d here."""\n',
    ],
    [
      'gemini',
      '.gemini/commands/c.toml',
      'description = "Run c"\nprompt = """\nmatch \\d here\n"""\n',
    ],
  ];

  async function upgrade(target: string, file: string, content: string): Promise<void> {
    await createProject('  markers: static\n', [target]);
    await write('.promptscript/project.prs', PROJECT);
    await write(file, content);
  }

  it.each(OLD)('takes over the file of %s', async (target, file, content) => {
    await upgrade(target, file, content);

    expect(await compile()).toBeUndefined();

    expect(await read(file)).toContain('# promptscript-generated: ');
  });

  it.each(OLD)('keeps the file of %s which the user changed', async (target, file, content) => {
    await upgrade(target, file, `${content}# mine\n`);

    expect(await compile()).toBe(1);

    expect(await read(file)).toBe(`${content}# mine\n`);
  });
});
