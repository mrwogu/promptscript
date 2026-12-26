import { describe, expect, it } from 'vitest';
import { claudeMcpAccess } from '../claude-mcp-access.js';
import type { McpServerDefinition, McpServerLimits } from '../mcp-helpers.js';

const TOOLS = ['mcp__s__read', 'mcp__s__write', 'mcp__sx__read', 'Read', 'Bash'];

const AUTHOR_ENTRIES = [
  'Read',
  '*',
  'mcp__*',
  'mcp__s',
  'mcp__s*',
  'mcp__s__*',
  'mcp__s__read',
  'mcp__s__wr*',
];

const LIMITS: McpServerLimits[] = [
  {},
  { disabled: true },
  { enabledTools: [] },
  { enabledTools: ['write'] },
  { enabledTools: ['read', 'write'] },
  { enabledTools: ['re*'] },
  { disabledTools: ['write'] },
  { disabledTools: ['*'] },
  { enabledTools: ['read', 'write'], disabledTools: ['read'] },
];

/** Whether a `tools` or `disallowedTools` entry matches a tool. */
function matches(entry: string, tool: string): boolean {
  if (/^mcp__[^_*]+$/.test(entry)) return tool.startsWith(`${entry}__`);
  return new RegExp(`^${entry.split('*').join('.*')}$`).test(tool);
}

function allows(tools: string[] | undefined, denied: string[] | undefined, tool: string): boolean {
  const listed = tools?.some((entry) => matches(entry, tool)) ?? true;
  return listed && !(denied ?? []).some((entry) => matches(entry, tool));
}

function entryAllows(limits: McpServerLimits, tool: string): boolean {
  if (limits.disabled) return false;
  const name = tool.slice('mcp__s__'.length);
  const listed = limits.enabledTools?.some((pattern) => matches(pattern, name)) ?? true;
  return listed && !(limits.disabledTools ?? []).some((pattern) => matches(pattern, name));
}

/** Every list of at most two entries, and no list. */
const AUTHOR_LISTS: (string[] | undefined)[] = [
  undefined,
  ...AUTHOR_ENTRIES.map((entry) => [entry]),
  ...AUTHOR_ENTRIES.flatMap((first, i) =>
    AUTHOR_ENTRIES.slice(i + 1).map((second) => [first, second])
  ),
];

const DEFINED: (McpServerDefinition | undefined)[] = [
  undefined,
  { name: 's', transport: 'http', enabledTools: ['read'] },
  { name: 's', transport: 'http', disabledTools: ['write'] },
  { name: 's', transport: 'http', disabled: true },
];

/** The tools which the output allows and the input does not. */
function widenedTools(
  tools: string[] | undefined,
  limits: McpServerLimits,
  defined: McpServerDefinition | undefined
): string[] {
  const access = claudeMcpAccess(
    [{ name: 's', limits, otherKeys: [] }],
    tools,
    undefined,
    defined ? [defined] : []
  );
  const granted = TOOLS.filter((tool) => {
    if (!allows(access.tools, access.disallowedTools, tool)) return false;
    if (!allows(tools, undefined, tool)) return true;
    if (!tool.startsWith('mcp__s__')) return false;
    // The top-level server limits only what a limit of the entry adds
    const fromServer = !limits.enabledTools || !defined || entryAllows(defined, tool);
    return !entryAllows(limits, tool) || !fromServer;
  });
  // An empty list is left out of the file, which grants every tool
  if (access.tools?.length === 0) granted.push('every tool');
  return granted.map((tool) => `${JSON.stringify({ tools, limits, defined })} allows ${tool}`);
}

describe('the tools a claude agent gets', () => {
  it('should never include one which its tools list or the MCP entry does not allow', () => {
    const cases = AUTHOR_LISTS.flatMap((tools) =>
      LIMITS.flatMap((limits) => DEFINED.map((defined) => ({ tools, limits, defined })))
    );

    const widened = cases.flatMap(({ tools, limits, defined }) =>
      widenedTools(tools, limits, defined)
    );

    expect(widened.slice(0, 5)).toEqual([]);
  });
});
