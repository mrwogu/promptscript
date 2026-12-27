import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { FormatterRegistry } from '../index.js';
import { getResourceCapabilityWarnings } from '../resource-capability-warnings.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';
const SERVER = 'shop';

function program(limits: Record<string, Value>): Program {
  return {
    type: 'Program',
    uses: [],
    blocks: [
      {
        type: 'Block',
        name: 'mcpServers',
        content: {
          type: 'ObjectContent',
          properties: { [SERVER]: { url: URL, ...limits } },
          loc: LOC,
        },
        loc: LOC,
      },
    ],
    extends: [],
    loc: LOC,
  };
}

/** The MCP file of a target with the server, and the warnings about its limits. */
function compile(
  target: string,
  limits: Record<string, Value>,
  version: string | undefined = 'full'
): { file: string | undefined; warnings: string[] } {
  const ast = program(limits);
  const output = FormatterRegistry.get(target)!.format(ast, { version });
  const file = (output.additionalFiles ?? []).find((candidate) =>
    /mcp|\.zed|\.continue\/config/.test(candidate.path)
  );
  const warnings = getResourceCapabilityWarnings(ast, target, version)
    .map((warning) => warning.message)
    .filter((message) => /does not apply/.test(message));
  return { file: file?.content, warnings };
}

const TARGETS = FormatterRegistry.list().filter((target) => compile(target, {}).file !== undefined);

/** How each target says that a server is off. A target which is not here leaves it out. */
const WRITES_OFF = ['antigravity', 'cline', 'crush', 'factory', 'roo'];

/** The keys of the enabled and disabled tools which a target reads. */
const TOOL_KEYS: Record<string, [string | undefined, string | undefined]> = {
  antigravity: ['enabledTools', 'disabledTools'],
  crush: ['enabled_tools', 'disabled_tools'],
  factory: ['enabledTools', 'disabledTools'],
  gemini: ['includeTools', 'excludeTools'],
  'qwen-code': ['includeTools', 'excludeTools'],
  roo: [undefined, 'disabledTools'],
  windsurf: [undefined, 'disabledTools'],
};

it('should check every target which writes an MCP file', () => {
  expect(TARGETS).toEqual(expect.arrayContaining([...WRITES_OFF, 'windsurf', 'zed']));
});

describe.each(TARGETS)('the MCP file of %s', (target) => {
  it.each<Record<string, Value>>([
    { enabledTools: [] },
    { disabled: true },
    { enabledTools: ['x'], disabledTools: ['x'] },
    { disabledTools: ['*'] },
  ])('should not give a server which is off with %j', (limits) => {
    const { file } = compile(target, limits);

    const isWritten = file?.includes(SERVER) ?? false;
    expect(isWritten).toBe(WRITES_OFF.includes(target));
    if (isWritten) expect(file).toMatch(/"disabled": true/);
    expect(file).not.toMatch(/\[\]/);
  });

  it('should keep a server on when a disabled tool is only the start of an enabled one', () => {
    const { file } = compile(target, { enabledTools: ['get_user'], disabledTools: ['get'] });

    expect(file).toContain(SERVER);
    expect(file).not.toContain('"disabled": true');
  });

  it('should write each tool list with its key, or warn', () => {
    const [enabled, disabled] = TOOL_KEYS[target] ?? [];

    const { file, warnings } = compile(target, {
      enabledTools: ['read', 'drop'],
      disabledTools: ['drop'],
    });

    const unwritten: string[] = [];
    for (const [field, key, list] of [
      ['enabledTools', enabled, ['read', 'drop']],
      ['disabledTools', disabled, ['drop']],
    ] as const) {
      if (key === undefined) unwritten.push(`"${field}"`);
      else expect(JSON.parse(file!).mcpServers[SERVER][key]).toEqual(list);
    }
    expect(warnings).toEqual(
      unwritten.length > 0 ? [expect.stringContaining(unwritten.join(' and '))] : []
    );
  });

  it('should warn about a pattern of disabled tools', () => {
    expect(compile(target, { disabledTools: ['get_*'] }).warnings).toEqual([
      expect.stringContaining('disabledTools'),
    ]);
  });
});

describe('the limits in the MCP file of windsurf', () => {
  function unconfirmed(limits: Record<string, Value>, version?: string): string[] {
    return getResourceCapabilityWarnings(program(limits), 'windsurf', version)
      .filter((warning) => warning.code === 'PS4002')
      .map((warning) => warning.message)
      .filter((message) => /does not confirm/.test(message));
  }

  it('should write "disabledTools" and warn that it is not confirmed', () => {
    const limits = { disabledTools: ['drop'] };

    const { file } = compile('windsurf', limits);

    expect(JSON.parse(file!).mcpServers[SERVER]).toMatchObject(limits);
    expect(unconfirmed(limits, 'full')).toEqual([
      `MCP server "shop": the documentation of target "windsurf" does not confirm "disabledTools" for ".windsurf/mcp_config.json", so the tools may still be on there.`,
    ]);
  });

  it.each<Record<string, Value>>([
    {},
    { disabled: false },
    { disabled: true },
    { disabledTools: ['*'] },
    { disabledTools: [] },
    { enabledTools: ['read'] },
    { disabledTools: ['get_*'] },
  ])('should not name a key as not confirmed for %j', (limits) => {
    expect(unconfirmed(limits, 'full')).toEqual([]);
  });

  it('should not warn when no MCP file is written', () => {
    expect(unconfirmed({ disabledTools: ['drop'] }, 'simple')).toEqual([]);
  });

  it('should not warn for a target which documents the keys', () => {
    const messages = getResourceCapabilityWarnings(
      program({ disabledTools: ['drop'] }),
      'roo',
      'full'
    );

    expect(messages).toEqual([]);
  });
});

describe.each(FormatterRegistry.list())('the MCP limit warnings of %s', (target) => {
  it.each([undefined, 'simple', 'multifile', 'full'])(
    'should be given only when version %s writes the file',
    (version) => {
      const { file, warnings } = compile(target, { disabledTools: ['get_*'] }, version);

      expect(warnings.length > 0).toBe(file !== undefined);
    }
  );
});
