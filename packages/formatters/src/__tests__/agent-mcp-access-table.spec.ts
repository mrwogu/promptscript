import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { ClaudeFormatter } from '../formatters/claude.js';
import { CodexFormatter } from '../formatters/codex.js';
import { FactoryFormatter } from '../formatters/factory.js';
import { GitHubFormatter } from '../formatters/github.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';
const TOOLS = ['read', 'read_secret', 'write'];

type Lists = Partial<
  Record<'enabledTools' | 'enabled_tools' | 'tools' | 'disabledTools' | 'disabled_tools', string[]>
>;

const ALLOW: Lists[] = [
  {},
  { enabledTools: ['read'] },
  { enabledTools: ['read_*'] },
  { enabled_tools: ['read'] },
  { tools: ['read', 'read_secret'] },
  { enabledTools: ['read'], enabled_tools: ['write'] },
  { enabledTools: ['read', 'write'], enabled_tools: ['read'] },
  { enabledTools: ['*'], enabled_tools: ['read'] },
];

const DENY: Lists[] = [
  {},
  { disabledTools: ['read_secret'] },
  { disabledTools: ['read_*'] },
  { disabledTools: ['*'] },
  { disabled_tools: ['read_secret'] },
  { disabledTools: ['write'], disabled_tools: ['read_secret'] },
  { disabledTools: ['write'], disabled_tools: ['read_*'] },
];

const CASES: Lists[] = ALLOW.flatMap((allow) => DENY.map((deny) => ({ ...allow, ...deny })));

function glob(pattern: string, name: string): boolean {
  return new RegExp(`^${pattern.split('*').join('.*')}$`).test(name);
}

function authorAllows(lists: Lists[], tool: string): boolean {
  return lists.every(({ enabledTools, enabled_tools, tools, disabledTools, disabled_tools }) => {
    const allow = [enabledTools, enabled_tools, tools].filter((list) => list !== undefined);
    const deny = [...(disabledTools ?? []), ...(disabled_tools ?? [])];
    return (
      allow.every((list) => list.some((pattern) => glob(pattern, tool))) &&
      !deny.some((pattern) => glob(pattern, tool))
    );
  });
}

/** The strings of one `key: [..]` or `key = [..]` line. */
function list(text: string, key: string): string[] | undefined {
  const line = new RegExp(`^\\s*${key}(?::| =) \\[(.*)\\]$`, 'm').exec(text);
  return line?.[1]
    ?.split(',')
    .map((item) => item.trim().replaceAll(/^['"]|['"]$/g, ''))
    .filter((item) => item !== '');
}

/**
 * What the written file grants, read as widely as it can be: a pattern allows
 * what it matches, and denies only its own literal name.
 */
const TARGETS = {
  claude: (agent: string, tool: string): boolean => {
    const denied = list(agent, 'disallowedTools') ?? [];
    return !denied.includes('mcp__s') && !denied.includes(`mcp__s__${tool}`);
  },
  github: (agent: string, tool: string): boolean => {
    if (!agent.includes('mcp-servers:')) return false;
    const tools = list(agent, 'tools') ?? ['*'];
    return tools.some((pattern) => glob(pattern, tool));
  },
  codex: (agent: string, tool: string): boolean => {
    if (!agent.includes('[mcp_servers.s]') || agent.includes('enabled = false')) return false;
    const allow = ['enabled_tools', 'enabledTools'].map((key) => list(agent, key));
    const deny = ['disabled_tools', 'disabledTools'].flatMap((key) => list(agent, key) ?? []);
    return (
      !deny.includes(tool) &&
      allow.every((tools) => tools?.some((pattern) => glob(pattern, tool)) ?? true)
    );
  },
  factory: (droid: string): boolean => /^mcpServers: \[.*\bs\b.*\]$/m.test(droid),
};

const FORMATTERS = {
  claude: new ClaudeFormatter(),
  github: new GitHubFormatter(),
  codex: new CodexFormatter(),
  factory: new FactoryFormatter(),
};

function agentFile(
  target: keyof typeof TARGETS,
  server: Record<string, Value>,
  entry: Value
): string {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  const ast: Program = {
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
  const output = FORMATTERS[target].format(ast, { version: 'full' });
  const file = output.additionalFiles?.find((f) => /(?:agents|droids)\/worker\./.test(f.path));
  return file?.content ?? '';
}

function widened(
  target: keyof typeof TARGETS,
  server: Record<string, Value>,
  entry: Value,
  authored: Lists[]
): string[] {
  const file = agentFile(target, server, entry);
  return TOOLS.filter((tool) => TARGETS[target](file, tool) && !authorAllows(authored, tool)).map(
    (tool) => `${JSON.stringify(authored)} allows ${tool}`
  );
}

const SERVER = { transport: 'http', url: URL };

describe.each(Object.keys(TARGETS) as (keyof typeof TARGETS)[])(
  'the MCP tools which a %s agent file grants',
  (target) => {
    it.each([
      ['an entry which names a server', (lists: Lists) => lists],
      ['an inline server', (lists: Lists) => ({ url: URL, ...lists })],
    ])('should never be wider than the lists of %s', (_, entry) => {
      const found = CASES.flatMap((lists) => widened(target, SERVER, entry(lists), [lists]));

      expect(found.slice(0, 5)).toEqual([]);
    });
  }
);

describe.each(['github', 'codex'] as const)(
  'a %s agent and a limited top-level server',
  (target) => {
    const entries: [string, (lists: Lists) => Value][] = [
      ['names it', (lists) => (Object.keys(lists).length > 0 ? lists : true)],
      ['adds a limit', (lists) => ({ disabledTools: ['write'], ...lists })],
    ];

    it.each(entries)('should never get more than it allows when the entry %s', (_, entry) => {
      const found = CASES.flatMap((lists) =>
        widened(target, { ...SERVER, ...lists }, entry({}), [lists])
      );

      expect(found.slice(0, 5)).toEqual([]);
    });

    it('should never get more than both lists allow', () => {
      const own: Lists[] = [{ enabledTools: ['read', 'read_secret'] }, { enabled_tools: ['read'] }];
      const found = own.flatMap((server) =>
        CASES.flatMap((lists) => widened(target, { ...SERVER, ...server }, lists, [server, lists]))
      );

      expect(found.slice(0, 5)).toEqual([]);
    });
  }
);
