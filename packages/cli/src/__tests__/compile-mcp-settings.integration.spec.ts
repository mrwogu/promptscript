import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileCommand } from '../commands/compile.js';
import { diffCommand } from '../commands/diff.js';

let directory: string;

const HEADER = '@meta { id: "mcp-settings" syntax: "1.4.0" }\n@identity { """\n  Helper.\n""" }\n';

async function writeSource(servers: string): Promise<void> {
  await writeFile(
    join(directory, '.promptscript', 'project.prs'),
    `${HEADER}@mcpServers {\n${servers}\n}\n`
  );
}

async function write(path: string, content: string): Promise<void> {
  await mkdir(join(directory, path, '..'), { recursive: true });
  await writeFile(join(directory, path), content);
}

async function read(path: string): Promise<string> {
  return readFile(join(directory, path), 'utf8');
}

async function compile(): Promise<void> {
  await compileCommand({ cwd: directory });
}

describe('compile with MCP servers in a settings file', () => {
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'prs-mcp-settings-'));
    vi.spyOn(process, 'cwd').mockReturnValue(directory);
    await mkdir(join(directory, '.promptscript'));
    await write(
      'promptscript.yaml',
      JSON.stringify({ id: 'mcp-settings', syntax: '1.4.0', targets: ['gemini', 'zed'] })
    );
    await writeSource('  s: { transport: "stdio" command: ["run"] }');
    process.exitCode = undefined;
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    process.exitCode = undefined;
    await rm(directory, { recursive: true, force: true });
  });

  it('should keep the settings of the user and remove a server which is turned off', async () => {
    await write('.gemini/settings.json', '{ "ui": { "a": 1 } }\n');
    await write('.zed/settings.json', '{\n  // mine\n  "theme": "x"\n}\n');

    await compile();

    expect(JSON.parse(await read('.gemini/settings.json'))).toEqual({
      ui: { a: 1 },
      mcpServers: { s: { command: 'run' } },
    });
    expect(await read('.zed/settings.json')).toContain('// mine');

    await writeSource('  s: { transport: "stdio" command: ["run"] disabled: true }');
    await compile();

    expect(JSON.parse(await read('.gemini/settings.json'))).toEqual({
      ui: { a: 1 },
      mcpServers: {},
    });
    expect(await read('.zed/settings.json')).toContain('"enabled": false');
  });

  it('should write no file when a settings file cannot be read', async () => {
    await write('.zed/settings.json', '{ "theme": ');

    await compile();

    expect(process.exitCode).toBe(1);
    expect(await read('.zed/settings.json')).toBe('{ "theme": ');
    expect(existsSync(join(directory, '.gemini', 'settings.json'))).toBe(false);
  });

  it('should replace the Zed file of an earlier release and remove the Gemini one', async () => {
    const old =
      JSON.stringify({ mcpServers: { s: { type: 'stdio', command: 'run' } } }, null, 2) + '\n';
    await write('.zed/settings.json', old);
    await write('.gemini/mcp_config.json', old);

    await compile();

    expect(JSON.parse(await read('.zed/settings.json'))).toEqual({
      context_servers: { s: { command: 'run' } },
    });
    expect(existsSync(join(directory, '.gemini', 'mcp_config.json'))).toBe(false);
  });

  it('should remove the old MCP file of a target which writes none now', async () => {
    await write(
      'promptscript.yaml',
      JSON.stringify({ id: 'mcp-settings', syntax: '1.4.0', targets: ['openhands', 'cline'] })
    );
    const old = '[mcp_servers.s]\ncommand = "run"\n';
    await write('.openhands/mcp_config.toml', old);
    await write('.cline/cline_mcp_settings.json', '{ "mine": true }\n');

    await compile();

    expect(existsSync(join(directory, '.openhands', 'mcp_config.toml'))).toBe(false);
    expect(await read('.cline/cline_mcp_settings.json')).toBe('{ "mine": true }\n');
  });

  it.each([
    ['gemini', '.gemini/settings.json', 'mcpServers'],
    ['qwen-code', '.qwen/settings.json', 'mcpServers'],
    ['crush', 'crush.json', 'mcp'],
    ['zed', '.zed/settings.json', 'context_servers'],
    ['kilo', '.kilo/kilo.json', 'mcp'],
  ])('should keep the token of the user for %s', async (target, path, key) => {
    await write(
      'promptscript.yaml',
      JSON.stringify({ id: 'mcp-settings', syntax: '1.4.0', targets: [target] })
    );
    const own = {
      command: target === 'kilo' ? ['run'] : 'run',
      env: { TOKEN: 'dummy-token' },
      headers: { Authorization: 'Bearer dummy-auth' },
      trust: true,
    };
    await write(path, JSON.stringify({ [key]: { s: own, off: own } }, null, 2) + '\n');
    await writeSource(
      '  s: { transport: "stdio" command: ["run"] env: { A: "b" } }\n' +
        '  off: { transport: "stdio" command: ["run"] disabled: true }'
    );

    await compile();

    const servers = (JSON.parse(await read(path)) as Record<string, Record<string, object>>)[key]!;
    expect(servers['s']).toMatchObject({
      env: { TOKEN: 'dummy-token' },
      headers: { Authorization: 'Bearer dummy-auth' },
      trust: true,
    });
    expect(servers['off']).toMatchObject(own);
    const output = vi.mocked(console.log).mock.calls.concat(vi.mocked(console.warn).mock.calls);
    expect(output.join('\n')).toContain('Changed MCP server "s"');
    expect(output.join('\n')).not.toContain('dummy');
  });

  it.each([
    ['gemini', '.gemini/settings.json', 'mcpServers', 'url'],
    ['qwen-code', '.qwen/settings.json', 'mcpServers', 'httpUrl'],
    ['crush', 'crush.json', 'mcp', 'url'],
    ['zed', '.zed/settings.json', 'context_servers', 'url'],
    ['kilo', '.kilo/kilo.json', 'mcp', 'url'],
  ])('should not move an entry with a header of %s', async (target, path, key, url) => {
    await write(
      'promptscript.yaml',
      JSON.stringify({ id: 'mcp-settings', syntax: '1.4.0', targets: [target] })
    );
    const own = { [url]: 'https://a.example', headers: { Authorization: 'Bearer dummy' } };
    const content = JSON.stringify({ [key]: { s: own } }, null, 2) + '\n';
    await write(path, content);
    await writeSource('  s: { transport: "http" url: "https://b.example" }');

    await compileCommand({ cwd: directory, force: true });

    expect(process.exitCode).toBe(1);
    expect(await read(path)).toBe(content);
    const output = vi.mocked(console.log).mock.calls.concat(vi.mocked(console.error).mock.calls);
    expect(output.join('\n')).toContain('headers.Authorization');
    expect(output.join('\n')).not.toContain('dummy');
  });

  it('should say in diff which entry stays', async () => {
    await write('.gemini/settings.json', '{ "mcpServers": { "s": { "command": "mine" } } }\n');
    await writeSource('  s: { transport: "stdio" command: ["run"] disabled: true }');

    // `prs diff` reads the project of the working folder.
    vi.mocked(process.cwd).mockRestore();
    const before = process.cwd();
    process.chdir(directory);
    try {
      for (const format of ['json', 'text'] as const) {
        vi.mocked(console.log).mockClear();
        await diffCommand({ pager: false, format });
        expect(vi.mocked(console.log).mock.calls.join('\n')).toContain(
          'It stays; remove it there.'
        );
      }
    } finally {
      process.chdir(before);
    }
  });
});
