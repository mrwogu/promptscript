import { describe, expect, it } from 'vitest';
import type { Program, Value } from '@promptscript/core';
import { claudeMcpAccess } from '../claude-mcp-access.js';
import { ClaudeFormatter } from '../formatters/claude.js';
import type { AgentMcpEntry, McpServerDefinition, McpServerLimits } from '../mcp-helpers.js';

const LOC = { file: 'project.prs', line: 1, column: 1 };
const URL = 'https://example.com/mcp';
const ENTRY = 'mcp__s__t__read';

/** The lists of a Claude agent which names the servers, and the MCP warnings. */
function compile(
  limits: Record<string, Record<string, Value>>,
  tools?: string[],
  mcpServers: Value = Object.keys(limits)
): { tools: string | undefined; denied: string | undefined; warnings: string[] } {
  const block = (name: string, properties: Record<string, Value>): Program['blocks'][number] => ({
    type: 'Block',
    name,
    content: { type: 'ObjectContent', properties, loc: LOC },
    loc: LOC,
  });
  const servers = Object.entries(limits).map(([name, own]) => [name, { url: URL, ...own }]);
  const worker = { description: 'Works', content: 'Work.', mcpServers, ...(tools && { tools }) };
  const output = new ClaudeFormatter().format(
    {
      type: 'Program',
      uses: [],
      blocks: [block('mcpServers', Object.fromEntries(servers)), block('agents', { worker })],
      extends: [],
      loc: LOC,
    },
    { version: 'full' }
  );
  const agent = output.additionalFiles?.find((f) => f.path.endsWith('worker.md'))?.content ?? '';
  return {
    tools: /^tools: (.*)$/m.exec(agent)?.[1],
    denied: /^disallowedTools: (.*)$/m.exec(agent)?.[1],
    warnings: (output.warnings ?? [])
      .map((warning) => warning.message)
      .filter((message) => message.startsWith('Agent ')),
  };
}

const unclear = (tool: string, limited: string): string =>
  `Agent "worker": the agent does not get "${tool}", because this can be a tool of MCP server "s" and of "s__t", and a limit of "${limited}" takes it.`;

describe('a tool of a server whose name starts like another one', () => {
  it.each([
    [['s', 's__t'], ENTRY],
    [['s__t', 's'], ENTRY],
    [['s'], ENTRY],
    [['s', 's__t'], 'mcp__s__t__*'],
  ])('should stay when the agent names %j and lists %s', (names, entry) => {
    const limits = { s: { enabledTools: ['read'] }, s__t: {} };

    const agent = compile(limits, ['mcp__s', entry], names);

    expect(agent).toEqual({
      tools: `['${entry}', 'mcp__s__read']`,
      denied: undefined,
      warnings: [],
    });
  });

  it('should be of the longest name', () => {
    const limits = { s: { enabledTools: ['read'] }, s__t: { enabledTools: ['x'] }, s__t__u: {} };

    const agent = compile(limits, ['mcp__s', 'mcp__s__t__x', 'mcp__s__t__u__y']);

    expect(agent.tools).toBe("['mcp__s__t__u__y', 'mcp__s__t__x', 'mcp__s__read']");
    expect(agent.warnings).toEqual([]);
  });

  it('should be taken by the limit of its own server', () => {
    const limits = { s: {}, s__t: { enabledTools: ['write'] } };

    const agent = compile(limits, ['mcp__s__x', ENTRY, 'mcp__s__t__write']);

    expect(agent.tools).toBe("['mcp__s__x', 'mcp__s__t__write']");
    expect(agent.warnings).toEqual([
      'Agent "worker": MCP server "s__t" does not get "read", because of "enabledTools" in @mcpServers.',
    ]);
  });
});

describe('a tool name which two servers have', () => {
  it('should stay when both servers allow it', () => {
    const agent = compile({ s: { enabledTools: ['t__read'] }, s__t: {} }, ['mcp__s', ENTRY]);

    expect(agent.tools).toBe(`['${ENTRY}']`);
    expect(agent.warnings).toEqual([]);
  });

  it.each<[string, Record<string, Value>, Record<string, Value>, string[], string, string]>([
    [
      'the enabled tools of the shorter one',
      { enabledTools: ['read', 't__write'] },
      {},
      ['mcp__s', ENTRY],
      's',
      "['mcp__s__read', 'mcp__s__t__write']",
    ],
    [
      'the enabled tools of the longer one',
      { enabledTools: ['read', 't__read'] },
      { enabledTools: ['write'] },
      ['mcp__s', 'mcp__s__t__write'],
      's__t',
      "['mcp__s__read']",
    ],
    [
      'the disabled tools of the shorter one',
      { disabledTools: ['t__read'] },
      {},
      ['mcp__s__x', ENTRY],
      's',
      `['mcp__s__x', '${ENTRY}']`,
    ],
    [
      'the disabled tools of the longer one',
      { enabledTools: ['read', 't__read'] },
      { disabledTools: ['read'] },
      ['mcp__s'],
      's__t',
      "['mcp__s__read']",
    ],
  ])('should be lost to %s, with both in the warning', (_, s, longer, tools, limited, kept) => {
    for (const names of [
      ['s', 's__t'],
      ['s__t', 's'],
    ]) {
      const agent = compile({ s, s__t: longer }, tools, names);

      expect(agent.tools).toBe(kept);
      expect(agent.warnings).toContain(unclear(ENTRY, limited));
    }
  });

  it('should be reported when the agent has no tools list', () => {
    const agent = compile({ s: { disabledTools: ['t__read', 'x'] }, s__t: {} });

    expect(agent.denied).toBe(`['${ENTRY}', 'mcp__s__x']`);
    expect(agent.warnings).toEqual([unclear(ENTRY, 's')]);
  });

  it('should not be reported when the tools list does not ask for it', () => {
    const agent = compile({ s: { disabledTools: ['t__read'] }, s__t: {} }, ['mcp__s__x']);

    expect(agent.warnings).toEqual([]);
  });
});

describe('an entry for a whole server', () => {
  it('should be reported when it reads as a tool of the shorter one', () => {
    const agent = compile({ s: { enabledTools: ['read'] }, s__t: {} }, ['mcp__s', 'mcp__s__t']);

    expect(agent.tools).toBe("['mcp__s__read']");
    expect(agent.warnings).toEqual([unclear('mcp__s__t', 's')]);
  });

  it('should be narrowed for both servers', () => {
    const limits = { s: { enabledTools: ['read'] }, s__t: { enabledTools: ['write'] } };

    const agent = compile(limits, ['mcp__s', 'mcp__s__t']);

    expect(agent.tools).toBe("['mcp__s__t__write', 'mcp__s__read']");
    expect(agent.warnings).toEqual([]);
  });

  it.each(['mcp__s', 'mcp__s__*'])('should not open the limited longer one with %s', (whole) => {
    const agent = compile({ s: {}, s__t: { enabledTools: ['write'] } }, [whole]);

    expect(agent.denied).toBe("['mcp__s__t__*']");
    expect(agent.warnings).toContain(
      `Agent "worker": MCP server "s__t" is limited with "enabledTools", but "${whole}" in the "tools" list of the agent also allows its other tools. The agent gets no tool of this server.`
    );
  });
});

const LISTS: (string[] | undefined)[] = [
  undefined,
  ...['mcp__s', 'mcp__s__*', 'mcp__s__t', 'mcp__s__t__*', ENTRY, 'mcp__s__t__write'].flatMap(
    (entry, i, all) => [[entry], ...all.slice(i + 1).map((other) => [entry, other])]
  ),
];
const LIMITS: McpServerLimits[] = [
  {},
  { disabled: true },
  { enabledTools: ['read'] },
  { enabledTools: ['t__read', 'read'] },
  { enabledTools: ['write'] },
  { disabledTools: ['t__read'] },
  { disabledTools: ['read'] },
  { disabledTools: ['re*'] },
];

/** Whether an entry matches a tool. A bare name with `__` is one tool. */
function matches(entry: string, tool: string): boolean {
  if (/^mcp__[a-z]+$/.test(entry)) return tool.startsWith(`${entry}__`);
  return entry.endsWith('*') ? tool.startsWith(entry.slice(0, -1)) : entry === tool;
}

function isAllowed({ disabled, enabledTools, disabledTools }: McpServerLimits, tool: string) {
  const isIn = (list: string[]): boolean => list.some((entry) => matches(entry, tool));
  return !disabled && (!enabledTools || isIn(enabledTools)) && !isIn(disabledTools ?? []);
}

/** The tools which an agent can call although a limit or its list takes them. */
function opened(
  s: McpServerLimits,
  longer: McpServerLimits,
  tools: string[] | undefined,
  names: string[]
): string[] {
  const limits: Record<string, McpServerLimits> = { s, s__t: longer };
  const entries = names.map((name): AgentMcpEntry => ({
    name,
    limits: limits[name]!,
    otherKeys: [],
  }));
  const servers: McpServerDefinition[] = names.map((name) => ({ name, transport: 'http' }));
  const access = claudeMcpAccess(entries, tools, undefined, servers);
  const grants = (list: string[] | undefined, tool: string): boolean =>
    list?.some((entry) => matches(entry, tool)) ?? true;
  const namesLonger = [...(s.enabledTools ?? []), ...(s.disabledTools ?? [])].some((tool) =>
    tool.startsWith('t__')
  );
  return ['mcp__s__read', 'mcp__s__x', 'mcp__s__t', ENTRY, 'mcp__s__t__write'].filter((tool) => {
    if (!grants(access.tools, tool)) return false;
    if (access.disallowedTools?.some((entry) => matches(entry, tool))) return false;
    const isOfLonger = tool.startsWith('mcp__s__t__');
    const byLonger = !isOfLonger || isAllowed(longer, tool.slice('mcp__s__t__'.length));
    const byShorter = (isOfLonger && !namesLonger) || isAllowed(s, tool.slice('mcp__s__'.length));
    // The author means the whole server with this entry
    const isMeant = isOfLonger && (tools ?? []).includes('mcp__s__t');
    return !(byLonger && byShorter && (isMeant || grants(tools, tool)));
  });
}

describe('the tools of a claude agent with servers named alike', () => {
  it('should never have one which a limit or the tools list does not allow', () => {
    const wrong = LIMITS.flatMap((s) =>
      LIMITS.flatMap((longer) =>
        LISTS.flatMap((tools) =>
          [
            ['s', 's__t'],
            ['s__t', 's'],
          ].flatMap((names) =>
            opened(s, longer, tools, names).map((tool) =>
              JSON.stringify({ s, longer, tools, names, tool })
            )
          )
        )
      )
    );

    expect(wrong.slice(0, 5)).toEqual([]);
  });
});
