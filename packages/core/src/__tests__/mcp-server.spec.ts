import { describe, expect, it } from 'vitest';
import type { Value } from '../types/index.js';
import {
  isReferenceValue,
  isToolSettingsTable,
  malformedToolLists,
  mergeToolLists,
  normalizeMcpServerConfig,
} from '../mcp-server.js';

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

describe('isToolSettingsTable', () => {
  it('should accept the settings of codex for each tool', () => {
    const table = { read: { approval_mode: 'approve' }, write: { output_token_limit: 1 } };

    expect(isToolSettingsTable(table)).toBe(true);
  });

  it.each([['read'], [['read']], [null], [{}], [{ read: true }], [{ read: { enabled: false } }]])(
    'should refuse %j',
    (value) => {
      expect(isToolSettingsTable(value)).toBe(false);
    }
  );
});

describe('malformedToolLists', () => {
  it('should name each list which cannot be read', () => {
    const names = malformedToolLists({
      enabledTools: 'a',
      enabled_tools: [1],
      tools: { a: { approval_mode: 'auto' } },
      disabledTools: [
        { type: 'TemplateExpression', name: 'p', loc: { file: 'a', line: 1, column: 1 } },
      ],
      disabled_tools: [['a']],
    });

    expect(names).toEqual(['enabledTools', 'disabled_tools']);
  });

  it('should read null as a list which is not written', () => {
    expect(malformedToolLists({ tools: null, disabledTools: null })).toEqual([]);
  });
});

describe('the switch of a server', () => {
  it('should read "enabled: false" as disabled, also against "disabled: false"', () => {
    const merged = mergeToolLists({ enabled: false, disabled: false });

    expect(merged).toEqual({ disabled: true });
  });

  it('should keep "enabled: true"', () => {
    expect(mergeToolLists({ enabled: true })).toEqual({ enabled: true });
  });

  it('should normalize a config with a command list and args', () => {
    const server = normalizeMcpServerConfig({ command: ['node'], args: ['a'] });

    expect(server).toEqual({ command: ['node', 'a'] });
  });

  it('should join a command and args which are texts', () => {
    const server = normalizeMcpServerConfig({ command: 'node', args: 'a' });

    expect(server).toEqual({ command: ['node', 'a'] });
  });
});

describe('isReferenceValue', () => {
  it.each(['${A}', '${env:A}', '$A', 'Bearer $A', '{{ a.b }}', '${{ secrets.A }}'])(
    'should take %s for a reference',
    (value) => {
      expect(isReferenceValue(value)).toBe(true);
    }
  );

  it.each(['', 'text', '${A:-b}', 'x${A}', 'costs $5', '{{ a b }}', '${{ github.token }}'])(
    'should take %j for a literal',
    (value) => {
      expect(isReferenceValue(value)).toBe(false);
    }
  );
});
