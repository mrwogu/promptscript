import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { appendAgentCapabilityWarnings } from '../agent-capability-warnings.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { CursorFormatter } from '../formatters/cursor.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GitHubFormatter } from '../formatters/github.js';
import { appendResourceCapabilityWarnings } from '../resource-capability-warnings.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';

const ALLOW_NAMES = ['enabledTools', 'enabled_tools', 'tools'];

const FORMS: [string, Value][] = [
  ['a string', 'read'],
  ['a number', 1],
  ['a map', { read: true }],
  ['an empty map', {}],
  ['a text block', { type: 'TextContent', value: 'read', loc: LOC }],
];

const FORMATTERS = [
  new ClaudeFormatter(),
  new CodexFormatter(),
  new CursorFormatter(),
  new FactoryFormatter(),
  new GitHubFormatter(),
];

function program(server: Record<string, Value>, entry: Value): Program {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  return {
    type: 'Program',
    uses: [],
    extends: [],
    loc: LOC,
    blocks: [
      block('mcpServers', { s: server }),
      block('agents', {
        worker: { description: 'Works', content: 'Work.', mcpServers: { s: entry } },
      }),
    ],
  };
}

function files(
  formatter: (typeof FORMATTERS)[number],
  ast: Program
): { content: (path: RegExp) => string; warnings: string[] } {
  const formatted = formatter.format(ast, { version: 'full' });
  const output = appendResourceCapabilityWarnings(
    appendAgentCapabilityWarnings(formatted, ast, formatter.name, 'full'),
    ast,
    formatter.name,
    'full'
  );
  return {
    content: (path) => output.additionalFiles?.find((f) => path.test(f.path))?.content ?? '',
    warnings: (output.warnings ?? []).map((warning) => warning.message),
  };
}

const AGENT_FILE = /(?:agents|droids)\/worker\./;
const MCP_FILE = /mcp(?:_config)?\.json$/;
const SERVER = { transport: 'http', url: URL };

/** Whether the agent file gives the agent a tool of the server. */
function grantsTools(target: string, agent: string): boolean {
  if (target === 'claude') return !/^disallowedTools: .*'mcp__s'/m.test(agent) && agent !== '';
  if (target === 'codex') return !/enabled_tools = \[\]|enabled = false/.test(agent);
  if (target === 'github') return agent.includes('mcp-servers:') && !agent.includes('tools: []');
  // Cursor and Factory files only name servers
  return target === 'factory' && /^mcpServers: \[.*\bs\b/m.test(agent);
}

describe.each(FORMATTERS.map((f) => [f.name, f] as const))(
  'a malformed allow list for %s',
  (target, formatter) => {
    const cases = ALLOW_NAMES.flatMap((name) =>
      FORMS.map(([form, value]) => ({ name, form, value }))
    );

    it.each(cases)('should leave a top-level server out for $form in $name', ({ name, value }) => {
      const output = files(formatter, program({ ...SERVER, [name]: value }, true));

      expect(output.content(MCP_FILE)).not.toContain('"s"');
      expect(output.warnings).toContain(
        `MCP server "s" is left out, because "${name}" is not a list of tool names.`
      );
    });

    it.each(cases)('should give the agent no tool for $form in $name', ({ name, value }) => {
      for (const entry of [{ [name]: value }, { url: URL, [name]: value }]) {
        const output = files(formatter, program(SERVER, entry));
        const agent = output.content(AGENT_FILE);

        expect(target !== 'cursor' && grantsTools(target, agent)).toBe(false);
        expect(output.warnings.filter((message) => message.includes('MCP server'))).not.toEqual([]);
      }
    });
  }
);

describe('the per-tool table of codex', () => {
  const tools = { read: { approval_mode: 'approve' } };

  it('should stay in an agent file and limit nothing', () => {
    const output = files(new CodexFormatter(), program(SERVER, { url: URL, tools }));

    expect(output.content(AGENT_FILE)).toContain('tools = {');
    expect(output.content(AGENT_FILE)).not.toContain('enabled_tools');
  });

  it('should keep a top-level server', () => {
    const output = files(new ClaudeFormatter(), program({ ...SERVER, tools }, true));

    expect(output.content(MCP_FILE)).toContain('"s"');
  });
});
