import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { FormatterRegistry } from '../index.js';
import { getResourceCapabilityWarnings } from '../resource-capability-warnings.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const SSE = { transport: 'sse', url: 'https://example.com/sse' };

const SERVERS: Record<string, Value> = {
  local: { command: ['npx', '-y', 'srv'], env: { A: 'b' }, timeoutMs: 1500 },
  remote: { url: 'https://example.com/mcp', headers: { H: 'v' } },
  events: SSE,
  off: { command: ['x'], disabled: true },
};

function program(servers: Record<string, Value>, hooks = false): Program {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  return {
    type: 'Program',
    uses: [],
    blocks: [
      block('mcpServers', servers),
      ...(hooks
        ? [block('hooks', { check: { event: 'post-tool-use', command: ['npm', 'test'] } })]
        : []),
    ],
    extends: [],
    loc: LOC,
  };
}

function settings(target: string, ast: Program): { content: unknown; removed: string[] } {
  const output = FormatterRegistry.get(target)!.format(ast, { version: 'full' });
  const file = output.additionalFiles!.find((candidate) => candidate.merge !== undefined)!;
  const value = file.merge!.operations[0]!.value as Record<string, unknown>;
  const removed = Object.keys(value).filter((name) => 'remove' in (value[name] as object));
  return { content: JSON.parse(file.content), removed };
}

const STDIO = { command: 'npx', args: ['-y', 'srv'], env: { A: 'b' } };
const REMOTE = { url: 'https://example.com/mcp', headers: { H: 'v' } };

describe('MCP servers in a settings file', () => {
  it('should use the keys of Gemini CLI and remove a server which is off', () => {
    const { content, removed } = settings('gemini', program(SERVERS));

    expect(content).toEqual({
      mcpServers: {
        local: { ...STDIO, timeout: 1500 },
        remote: { ...REMOTE, type: 'http' },
        events: { url: SSE.url, type: 'sse' },
      },
    });
    expect(removed).toEqual(['off']);
  });

  it('should use httpUrl of Qwen Code for streamable HTTP', () => {
    const { content, removed } = settings('qwen-code', program(SERVERS));

    expect(content).toEqual({
      mcpServers: {
        local: { ...STDIO, timeout: 1500 },
        remote: { httpUrl: REMOTE.url, headers: REMOTE.headers },
        events: { url: SSE.url },
      },
    });
    expect(removed).toEqual(['off']);
  });

  it('should use the keys of Crush', () => {
    const { content, removed } = settings('crush', program(SERVERS));

    expect(content).toEqual({
      mcp: {
        local: { type: 'stdio', ...STDIO, timeout: 2 },
        remote: { type: 'http', ...REMOTE },
        events: { type: 'sse', url: SSE.url },
        off: { type: 'stdio', command: 'x', disabled: true },
      },
    });
    expect(removed).toEqual([]);
  });

  it('should use context_servers of Zed and leave out an SSE server', () => {
    const { content, removed } = settings('zed', program(SERVERS));

    expect(content).toEqual({
      context_servers: {
        local: { ...STDIO, timeout: 2 },
        remote: REMOTE,
        off: { command: 'x', enabled: false },
      },
    });
    expect(removed).toEqual(['events']);
    expect(getResourceCapabilityWarnings(program(SERVERS), 'zed', 'full')).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining('"events": Zed connects') })
    );
  });

  it('should use the local and remote types of Kilo', () => {
    const { content } = settings('kilo', program(SERVERS));

    expect(content).toEqual({
      mcp: {
        local: {
          type: 'local',
          command: ['npx', '-y', 'srv'],
          environment: { A: 'b' },
          timeout: 1500,
        },
        remote: { type: 'remote', ...REMOTE },
        events: { type: 'remote', url: SSE.url },
        off: { type: 'local', command: ['x'], enabled: false },
      },
    });
  });

  it('should name the entry which it wrote for a server which is off now', () => {
    const output = FormatterRegistry.get('gemini')!.format(program(SERVERS), { version: 'full' });
    const file = output.additionalFiles!.find((candidate) => candidate.merge !== undefined)!;

    expect(file.merge!.operations[0]!.value).toMatchObject({ off: { remove: { command: 'x' } } });
  });

  it('should remove a server with a tool list which cannot be read', () => {
    const { removed } = settings('zed', program({ s: { command: ['x'], enabledTools: 'read' } }));

    expect(removed).toEqual(['s']);
  });

  it('should write the hooks and the servers of Gemini CLI into one file', () => {
    const output = FormatterRegistry.get('gemini')!.format(program(SERVERS, true), {
      version: 'full',
    });

    const files = output.additionalFiles!.filter((file) => file.path === '.gemini/settings.json');
    expect(files).toHaveLength(1);
    expect(Object.keys(JSON.parse(files[0]!.content))).toEqual(['mcpServers', 'hooks']);
    expect(files[0]!.merge).toBeDefined();
  });
});
