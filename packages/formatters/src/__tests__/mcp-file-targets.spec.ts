import { describe, expect, it } from 'vitest';
import { TARGET_DEFINITIONS, type KnownTarget, type Program, type Value } from '@promptscript/core';
import { FormatterRegistry } from '../index.js';
import { getResourceCapabilityWarnings } from '../resource-capability-warnings.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';

function program(limits: Record<string, Value>): Program {
  return {
    type: 'Program',
    uses: [],
    blocks: [
      {
        type: 'Block',
        name: 'mcpServers',
        content: { type: 'ObjectContent', properties: { s: { url: URL, ...limits } }, loc: LOC },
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
  // Codex has its own writer and warnings
  const path = target === 'codex' ? '' : TARGET_DEFINITIONS[target as KnownTarget].mcpConfigPath;
  const file = (output.additionalFiles ?? []).find((candidate) => candidate.path === path);
  const warnings = getResourceCapabilityWarnings(ast, target, version)
    .map((warning) => warning.message)
    .filter((message) => /does not apply/.test(message));
  return { file: file?.content, warnings };
}

const TARGETS = FormatterRegistry.list().filter((target) => compile(target, {}).file !== undefined);

/** How each target says that a server is off. A target which is not here leaves it out. */
const WRITES_OFF = ['antigravity', 'crush', 'factory', 'kilo', 'roo', 'windsurf', 'zed'];

/** The key of the servers in the file, where it is not `mcpServers`. */
const SERVER_KEYS: Record<string, string> = { crush: 'mcp', github: 'servers' };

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
  expect(TARGETS).toEqual(
    expect.arrayContaining([...WRITES_OFF, 'continue', 'gemini', 'qwen-code'])
  );
});

it.each([
  ['roo', '.roo/mcp.json', '.roo/mcp_settings.json'],
  ['windsurf', '.devin/mcp_config.json', '.windsurf/mcp_config.json'],
  ['continue', '.continue/mcpServers/mcp.json', '.continue/config.json'],
  ['gemini', '.gemini/settings.json', '.gemini/mcp_config.json'],
  ['qwen-code', '.qwen/settings.json', '.qwen/mcp.json'],
  ['crush', 'crush.json', '.crush/mcp.json'],
  ['zed', '.zed/settings.json', '.zed/settings.json'],
  ['kilo', '.kilo/kilo.json', '.kilocode/mcp_settings.json'],
])('should write the MCP file of %s where the tool reads it', (target, path, before) => {
  const output = FormatterRegistry.get(target)!.format(program({}), { version: 'full' });

  const file = output.additionalFiles?.find((candidate) => candidate.path === path);
  expect(file?.retiredOutputFiles?.map((retired) => retired.path)).toEqual([before]);
});

it.each([
  ['cline', '.cline/cline_mcp_settings.json'],
  ['goose', '.goose/mcp_config.json'],
  ['openhands', '.openhands/mcp_config.toml'],
])('should write no MCP file for %s and name the old one', (target, before) => {
  const output = FormatterRegistry.get(target)!.format(program({}), { version: 'full' });

  expect(output.additionalFiles?.some((file) => file.path === before)).not.toBe(true);
  expect(output.retiredOutputFiles?.map((retired) => retired.path)).toEqual([before]);
  expect(getResourceCapabilityWarnings(program({}), target, 'full')).toEqual([
    expect.objectContaining({ suggestion: expect.stringContaining('Add the servers to') }),
  ]);
});

describe.each(TARGETS)('the MCP file of %s', (target) => {
  it.each<Record<string, Value>>([
    { enabledTools: [] },
    { disabled: true },
    { enabledTools: ['x'], disabledTools: ['x'] },
    { disabledTools: ['*'] },
  ])('should not give a server which is off with %j', (limits) => {
    const { file } = compile(target, limits);

    const isWritten = file?.includes(URL) ?? false;
    expect(isWritten).toBe(WRITES_OFF.includes(target));
    if (isWritten) expect(file).toMatch(/"disabled": true|"enabled": false/);
    expect(file).not.toMatch(/\[\]/);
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
      else expect(JSON.parse(file!)[SERVER_KEYS[target] ?? 'mcpServers'].s[key]).toEqual(list);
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

describe.each(FormatterRegistry.list())('the MCP limit warnings of %s', (target) => {
  it.each([undefined, 'simple', 'multifile', 'full'])(
    'should be given only when version %s writes the file',
    (version) => {
      const { file, warnings } = compile(target, { disabledTools: ['get_*'] }, version);

      expect(warnings.length > 0).toBe(file !== undefined);
    }
  );
});
