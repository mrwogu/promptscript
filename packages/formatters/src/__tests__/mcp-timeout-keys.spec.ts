import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { AntigravityFormatter } from '../formatters/antigravity.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GeminiFormatter } from '../formatters/gemini.js';
import { QwenCodeFormatter } from '../formatters/qwen-code.js';
import { RooFormatter } from '../formatters/roo.js';
import { appendResourceCapabilityWarnings } from '../resource-capability-warnings.js';
import type { FormatOptions, FormatterOutput } from '../types.js';

const LOC = { file: 'project.prs', line: 3, column: 1 };

function program(timeoutMs: Value, limits: Record<string, Value> = {}): Program {
  return {
    type: 'Program',
    uses: [],
    extends: [],
    blocks: [
      {
        type: 'Block',
        name: 'mcpServers',
        content: {
          type: 'ObjectContent',
          properties: { s: { command: ['run'], timeoutMs, ...limits } },
          loc: LOC,
        },
        loc: LOC,
      },
    ],
    loc: LOC,
  };
}

interface Formatter {
  format(ast: Program, options?: FormatOptions): FormatterOutput;
}

function server(formatter: Formatter, path: string, timeoutMs: number): Record<string, unknown> {
  const output = formatter.format(program(timeoutMs), { version: 'full' });
  const file = output.additionalFiles?.find((candidate) => candidate.path === path);
  const json = JSON.parse(file!.content) as { mcpServers: Record<string, object> };
  const { type, command, ...keys } = json.mcpServers['s'] as Record<string, unknown>;
  expect([type, command]).toEqual(['stdio', 'run']);
  return keys;
}

describe('the timeout in an MCP file', () => {
  it.each<[Formatter, string, number, Record<string, number>]>([
    [new ClaudeFormatter(), '.mcp.json', 1000, { timeout: 1000 }],
    [new ClaudeFormatter(), '.mcp.json', 999, {}],
    [new FactoryFormatter(), '.factory/mcp.json', 500, { timeout: 500 }],
    [new GeminiFormatter(), '.gemini/mcp_config.json', 5000, { timeout: 5000 }],
    [new QwenCodeFormatter(), '.qwen/mcp.json', 5000, { timeout: 5000 }],
    [new AntigravityFormatter(), '.agents/mcp_config.json', 1500, { timeoutSeconds: 2 }],
    [new RooFormatter(), '.roo/mcp_settings.json', 100, { timeout: 1 }],
    [new RooFormatter(), '.roo/mcp_settings.json', 7_200_000, { timeout: 3600 }],
    [new CursorFormatter(), '.cursor/mcp.json', 5000, { timeoutMs: 5000 }],
  ])('should use the key of the tool: %#', (formatter, path, timeoutMs, expected) => {
    expect(server(formatter, path, timeoutMs)).toEqual(expected);
  });
});

it('should write the timeout next to the tool lists of the target', () => {
  const output = new GeminiFormatter().format(program(5000, { enabledTools: ['read'] }), {
    version: 'full',
  });
  const file = output.additionalFiles?.find(({ path }) => path === '.gemini/mcp_config.json');

  expect(JSON.parse(file!.content)).toMatchObject({
    mcpServers: { s: { includeTools: ['read'], timeout: 5000 } },
  });
});

describe('the timeout of codex', () => {
  const output = new CodexFormatter().format(program(1500), { version: 'full' });

  it('should be only in the keys of config.toml', () => {
    const config = output.additionalFiles?.find(({ path }) => path === '.codex/config.toml');

    expect(config?.content).toBe(
      '[mcp_servers.s]\ncommand = "run"\nstartup_timeout_sec = 1.5\ntool_timeout_sec = 1.5\n'
    );
  });

  it('should stay timeoutMs in the old file which compile looks for', () => {
    const [retired] = output.retiredOutputFiles ?? [];

    expect(retired?.path).toBe('.codex/mcp.json');
    expect(retired?.content).toContain('"timeoutMs": 1500');
  });
});

describe('a timeout below the minimum of claude', () => {
  const warnings = (target: string, timeoutMs: number, version = 'full'): string[] => {
    const output = appendResourceCapabilityWarnings(
      { path: 'CLAUDE.md', content: '' },
      program(timeoutMs),
      target,
      version
    );
    return (output.warnings ?? []).map((warning) => warning.message);
  };

  it('should be reported', () => {
    expect(warnings('claude', 999)).toEqual([
      'MCP server "s": "timeoutMs" is below 1000, the shortest "timeout" of ".mcp.json". It will be omitted.',
    ]);
  });

  it('should be reported for grok only when it writes the file', () => {
    expect(warnings('grok', 999)).toEqual(warnings('claude', 999));
    expect(warnings('grok', 999, 'simple')).toEqual(warnings('grok', 1000, 'simple'));
    expect(warnings('grok', 999, 'multifile')).toEqual(warnings('grok', 1000, 'multifile'));
    expect(warnings('grok', 1000)).toEqual([]);
  });

  it.each<Record<string, Value>>([{ disabled: true }, { enabledTools: [] }])(
    'should not be reported for a server which the file leaves out, %j',
    (limits) => {
      const { warnings: found = [] } = appendResourceCapabilityWarnings(
        { path: 'CLAUDE.md', content: '' },
        program(999, limits),
        'claude',
        'full'
      );

      expect(found.filter(({ message }) => message.includes('timeoutMs'))).toEqual([]);
    }
  );

  it('should not be reported for another target or a long enough timeout', () => {
    expect(warnings('factory', 999)).toEqual([]);
    expect(warnings('claude', 1000)).toEqual([]);
  });
});
