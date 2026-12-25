import { describe, expect, it } from 'vitest';
import { normalizeMcpServerConfig } from '../mcp-server.js';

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
    const config = { transport: 'sse', command: ['run'], enabledTools: ['a'], tools: ['b'] };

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
