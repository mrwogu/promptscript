import { describe, expect, it } from 'vitest';
import type { Value } from '../types/index.js';
import { mergeToolLists, normalizeMcpServerConfig } from '../mcp-server.js';

describe('normalizeMcpServerConfig', () => {
  it('should use the names of @mcpServers', () => {
    const server = normalizeMcpServerConfig({
      type: 'local',
      command: 'run',
      args: ['-v'],
      tools: ['read'],
    });

    expect(server).toEqual({
      transport: 'stdio',
      command: ['run', '-v'],
      enabledTools: ['read'],
    });
  });

  it('should add no transport which the config does not name', () => {
    expect(normalizeMcpServerConfig({ command: 'run' })).toEqual({ command: ['run'] });
  });

  it('should keep the values which already have these names', () => {
    const config = { transport: 'sse', command: ['run'], enabledTools: ['a'], tools: ['a', 'b'] };

    const server = normalizeMcpServerConfig(config);

    expect(server).toEqual({ transport: 'sse', command: ['run'], enabledTools: ['a'] });
  });

  it.each([
    ['streamable-http', 'http'],
    ['ws', 'ws'],
    [1, 1],
  ])('should read the transport %j as %j', (type, transport) => {
    expect(normalizeMcpServerConfig({ type })).toEqual({ transport });
  });
});

describe('mergeToolLists', () => {
  it('should keep what every allow list has and add up the deny lists', () => {
    const merged = mergeToolLists({
      enabledTools: ['a', 'b'],
      enabled_tools: ['b', 'c'],
      tools: ['*'],
      disabledTools: ['x'],
      disabled_tools: ['x', 'y'],
    });

    expect(merged).toEqual({ enabledTools: ['b'], disabledTools: ['x', 'y'] });
  });

  it('should keep a list of every tool', () => {
    const merged = mergeToolLists({ tools: ['*'], disabled_tools: ['x'] });

    expect(merged).toEqual({ enabledTools: ['*'], disabledTools: ['x'] });
  });

  it.each<[Record<string, Value>]>([
    [{ disabled_tools: 'x' }],
    [{ disabledTools: [1] }],
    [{ enabled_tools: 'x' }],
  ])('should allow no tool for %j', (list) => {
    expect(mergeToolLists({ tools: ['*'], ...list })).toEqual({ enabledTools: [] });
  });
});
