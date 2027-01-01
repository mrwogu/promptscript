import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { GitHubFormatter } from '../formatters/github.js';
import { GrokFormatter } from '../formatters/grok.js';
import { FormatterRegistry } from '../index.js';
import { matchesPattern } from '../mcp-helpers.js';
import { getResourceCapabilityWarnings } from '../resource-capability-warnings.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';

function program(servers: Record<string, Record<string, Value>>): Program {
  const properties = Object.fromEntries(
    Object.entries(servers).map(([name, config]) => [name, { url: URL, ...config }])
  );
  return {
    type: 'Program',
    uses: [],
    blocks: [
      {
        type: 'Block',
        name: 'mcpServers',
        content: { type: 'ObjectContent', properties, loc: LOC },
        loc: LOC,
      },
    ],
    extends: [],
    loc: LOC,
  };
}

const messages = (ast: Program, target: string): string[] =>
  getResourceCapabilityWarnings(ast, target, 'full').map((warning) => warning.message);

describe.each([
  ['claude', new ClaudeFormatter(), '.mcp.json', 'mcpServers'],
  ['cursor', new CursorFormatter(), '.cursor/mcp.json', 'mcpServers'],
  ['github', new GitHubFormatter(), '.vscode/mcp.json', 'servers'],
  ['grok', new GrokFormatter(), '.mcp.json', 'mcpServers'],
])('the MCP file of %s', (target, formatter, path, wrapper) => {
  const write = (ast: Program): Record<string, unknown> => {
    const output = formatter.format(ast, { version: 'full' });
    const file = output.additionalFiles?.find((candidate) => candidate.path === path);
    return (JSON.parse(file?.content ?? '{}') as Record<string, Record<string, unknown>>)[wrapper]!;
  };

  it.each<Record<string, Value>>([
    { disabled: true },
    { enabled: false },
    { enabledTools: [] },
    { disabledTools: ['*'] },
    { enabledTools: ['x'], disabledTools: ['x'] },
    { enabledTools: ['get_a', 'get_b'], disabledTools: ['get_*'] },
    { enabledTools: ['get_*'], disabledTools: ['get_*'] },
  ])('should leave out a server which is off with %j, without a warning', (limits) => {
    const ast = program({ off: limits, on: {} });

    expect(Object.keys(write(ast))).toEqual(['on']);
    expect(messages(ast, target)).toEqual([]);
  });

  it.each<Record<string, Value>>([
    { enabledTools: ['x', 'y'], disabledTools: ['x'] },
    { enabledTools: ['get_*'], disabledTools: ['get_a*'] },
  ])('should keep a server which has a tool left with %j', (limits) => {
    expect(Object.keys(write(program({ s: limits })))).toEqual(['s']);
  });

  it('should write no tool list and warn once for the server', () => {
    const ast = program({ s: { enabledTools: ['read'], disabledTools: ['delete'] } });

    expect(write(ast)['s']).toEqual({ type: 'http', url: URL });
    expect(messages(ast, target)).toEqual([
      `MCP server "s": target "${target}" does not apply "enabledTools" and "disabledTools" from its MCP file, so the tools are not limited there.`,
    ]);
  });
});

describe('the warning for patterns of disabled tools', () => {
  it.each([
    [['get_*'], '("get_*")'],
    [['q7w8e9r0t1y2*'], '(an entry which is not shown)'],
    [['get_*', 'q7w8e9r0t1y2*'], '("get_*", an entry which is not shown)'],
  ])('should read as a sentence with %j', (disabledTools, shown) => {
    expect(messages(program({ s: { disabledTools } }), 'gemini')).toEqual([
      `MCP server "s": target "gemini" does not apply the patterns in "disabledTools" ${shown} from its MCP file, so the tools are not limited there.`,
    ]);
  });
});

describe('the suggestion for a claude MCP file', () => {
  const suggestion = (limits: Record<string, Value>): string | undefined =>
    getResourceCapabilityWarnings(program({ 'my.api': limits }), 'claude', 'full')[0]?.suggestion;

  it('should name the deny rules of the disabled tools', () => {
    expect(suggestion({ disabledTools: ['delete'] })).toBe(
      'Add "mcp__my_api__delete" to "settings.permissions.deny" of the claude target.'
    );
  });

  it('should write both names of a rule as Claude Code writes them', () => {
    expect(suggestion({ disabledTools: ['files.read', 'get.*'] })).toBe(
      'Add "mcp__my_api__files_read", "mcp__my_api__get_*" to "settings.permissions.deny" of the claude target.'
    );
  });

  it('should also name the other tools when both lists limit them', () => {
    expect(suggestion({ enabledTools: ['read', 'drop'], disabledTools: ['drop'] })).toBe(
      'Add "mcp__my_api__drop" to "settings.permissions.deny" of the claude target. Also deny each other tool which "enabledTools" does not name, as "mcp__my_api__<tool>".'
    );
  });

  it('should not name other tools when "*" enables all of them', () => {
    expect(suggestion({ enabledTools: ['*'], disabledTools: ['drop'] })).toBe(
      'Add "mcp__my_api__drop" to "settings.permissions.deny" of the claude target.'
    );
  });

  it('should say how to deny tools which the enabled list does not have', () => {
    expect(suggestion({ enabledTools: ['read'] })).toContain('as "mcp__my_api__<tool>".');
  });
});

describe('a target without a documented project MCP file', () => {
  it.each(['cline', 'goose', 'openhands'])('should say that %s does not read it', (target) => {
    expect(messages(program({ s: {}, t: {} }), target)).toEqual([
      expect.stringContaining(`Target "${target}" documents no project MCP file`),
    ]);
  });
});

describe.each(['claude', 'cursor', 'github', 'grok', 'cline', 'goose', 'openhands'])(
  'the MCP file warnings of %s',
  (target) => {
    it.each([undefined, 'simple', 'multifile', 'full'])(
      'should be given only when version %s writes the file',
      (version) => {
        const ast = program({ s: { disabledTools: ['delete'] } });
        const output = FormatterRegistry.get(target)!.format(ast, { version });
        const written = (output.additionalFiles ?? []).some((file) => /mcp/.test(file.path));

        const warnings = getResourceCapabilityWarnings(ast, target, version).filter((warning) =>
          /does not apply|is not expected to read/.test(warning.message)
        );

        expect(warnings.length > 0).toBe(written);
      }
    );
  }
);

describe('a tool name without a star', () => {
  it.each([
    ['get', 'get', true],
    ['get_user', 'get', false],
    ['get_user', 'user', false],
    ['get', '', false],
    ['get_user', 'get*', true],
  ])('%s matches %j: %s', (tool, pattern, expected) => {
    expect(matchesPattern(tool, pattern)).toBe(expected);
  });
});

describe('a tool pattern with more than one star', () => {
  it.each([
    ['get_user_by_id', true],
    ['get__by_', true],
    ['get_user', false],
    ['get_by_', false],
  ])('matches %s: %s', (tool, expected) => {
    expect(matchesPattern(tool, 'get_*_by_*')).toBe(expected);
  });
});
