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

const NAMES = ['enabledTools', 'enabled_tools', 'tools', 'disabledTools', 'disabled_tools'];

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
    // The formatter has some of them already
    warnings: [...new Set((output.warnings ?? []).map((warning) => warning.message))],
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
  'a malformed tool list for %s',
  (target, formatter) => {
    const cases = NAMES.flatMap((name) => FORMS.map(([form, value]) => ({ name, form, value })));
    cases.push(
      { name: 'disabledTools', form: 'a list with a number', value: [1] },
      { name: 'disabled_tools', form: 'a list with a list', value: [['read']] }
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

it('should report a pattern which codex does not apply from an agent file', () => {
  const output = files(new CodexFormatter(), program(SERVER, { url: URL, disabledTools: ['a_*'] }));

  expect(output.warnings).toContain(
    'Agent "worker": MCP server "s" has a pattern in "disabledTools", which target "codex" is not known to support. The server is written as disabled, which current Codex does not apply from an agent file. The agent gets the MCP servers of the session.'
  );
});

it('should report tools which github does not get from the top-level server', () => {
  const server = { ...SERVER, enabledTools: ['read'] };

  const output = files(new GitHubFormatter(), program(server, { enabledTools: ['write'] }));

  expect(output.content(AGENT_FILE)).toContain('tools: []');
  expect(output.warnings).toContain(
    'Agent "worker": MCP server "s" does not get "write", because the "tools" list of the agent or @mcpServers does not allow it.'
  );
});

describe.each(FORMATTERS.map((f) => [f.name, f] as const))(
  '"enabled: false" for %s',
  (target, formatter) => {
    it.each([
      ['an entry which names a server', { enabled: false }],
      ['an inline server', { url: URL, enabled: false }],
      [
        'an inline server which also says "disabled: false"',
        { url: URL, enabled: false, disabled: false },
      ],
    ])('should be applied to %s', (_, entry) => {
      const output = files(formatter, program(SERVER, entry));
      const agent = output.content(AGENT_FILE);

      // Cursor and Factory files only name servers
      if (target !== 'cursor') expect(grantsTools(target, agent)).toBe(false);
      expect(output.warnings.filter((message) => message.includes('"enabled"'))).toEqual([]);
    });

    it('should be applied to a top-level server', () => {
      const output = files(formatter, program({ ...SERVER, enabled: false }, true));
      const file = output.content(MCP_FILE);

      expect(file === '' || !file.includes('"s"') || file.includes('"disabled": true')).toBe(true);
    });
  }
);

describe.each(FORMATTERS.map((f) => [f.name, f] as const))(
  'the per-tool table for %s',
  (target, formatter) => {
    const tools = { read: { approval_mode: 'approve' } };
    const table = 'the "tools" table is not applied';

    it('should be reported for a top-level server', () => {
      const output = files(formatter, program({ ...SERVER, tools }, true));

      expect(output.warnings.filter((message) => message.includes(table))).toHaveLength(1);
    });

    it('should be reported for an entry which no agent file writes', () => {
      const named = files(formatter, program(SERVER, { tools }));
      const own = files(formatter, program(SERVER, { url: URL, tools }));

      expect(named.warnings.filter((message) => message.includes(table))).toHaveLength(1);
      expect(own.warnings.filter((message) => message.includes(table))).toHaveLength(
        target === 'codex' ? 0 : 1
      );
    });

    it('should allow no tool when a setting is no setting of codex', () => {
      const output = files(
        formatter,
        program(SERVER, { url: URL, tools: { read: { enabled: false } } })
      );

      if (target !== 'cursor') {
        expect(grantsTools(target, output.content(AGENT_FILE))).toBe(false);
      }
      expect(output.warnings.join('\n')).toContain('"tools" is not a list of tool names');
    });
  }
);

it('should name the list of the entry which denies an enabled tool for github', () => {
  const entry = { enabledTools: ['read', 'write'], disabledTools: ['write'] };

  const output = files(new GitHubFormatter(), program(SERVER, entry));

  expect(output.warnings.filter((message) => message.includes('does not get'))).toEqual([
    'Agent "worker": MCP server "s" does not get "write", because "disabledTools" of the entry names it.',
  ]);
});

it.each(FORMATTERS.map((f) => [f.name, f] as const))(
  'should not report "enabled: true" for %s',
  (_, formatter) => {
    const output = files(formatter, program(SERVER, { enabled: true }));

    expect(output.warnings.filter((message) => message.includes('"enabled"'))).toEqual([]);
  }
);
