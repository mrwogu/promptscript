import { limitKeys, type AgentMcpEntry } from './mcp-helpers.js';

/** What a Claude subagent file says about the MCP servers of the agent. */
export interface ClaudeMcpAccess {
  /** The servers to list in `mcpServers`. */
  servers: AgentMcpEntry[];
  tools?: string[];
  disallowedTools?: string[];
  /** Servers denied as a whole, because there is no `tools` list to narrow. */
  denied: string[];
}

/** Claude Code puts `_` for other characters in the names of MCP tools. */
function toolNamePart(name: string): string {
  return name.replaceAll(/[^\w-]/g, '_');
}

/** The `tools` list with only these tools of the server. */
function narrowAllowList(allow: readonly string[], server: string, tools: string[]): string[] {
  const others = allow.filter((tool) => tool !== server && !tool.startsWith(`${server}__`));
  return [...new Set([...others, ...tools.map((tool) => `${server}__${toolNamePart(tool)}`)])];
}

/** The deny rule of a whole server. A bare name with `__` or a final `_` reads as another one. */
function wholeServerRule(name: string): string {
  const part = toolNamePart(name);
  const isAmbiguous = part.includes('__') || part.endsWith('_');
  return isAmbiguous ? `mcp__${part}__*` : `mcp__${part}`;
}

/** Put the limits of one entry into the access of the agent. */
function addEntry(access: ClaudeMcpAccess, entry: AgentMcpEntry, deny: string[]): void {
  const limits = entry.server ?? entry.limits;
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  const allow = access.tools?.includes('mcp__*') ? undefined : access.tools;

  if (limits.disabled || enabled?.length === 0 || (enabled && !allow)) {
    deny.push(wholeServerRule(entry.name));
    if (!limits.disabled && enabled?.length) access.denied.push(entry.name);
    return;
  }
  const server = `mcp__${toolNamePart(entry.name)}`;
  if (enabled && allow) access.tools = narrowAllowList(allow, server, enabled);
  deny.push(...(limits.disabledTools ?? []).map((tool) => `${server}__${toolNamePart(tool)}`));
  access.servers.push(
    entry.server ? { ...entry, server: { ...entry.server, enabledTools: undefined } } : entry
  );
}

/**
 * `mcpServers` only adds to what a subagent inherits, so the limits of an
 * entry go to `tools` and `disallowedTools`.
 *
 * @see https://code.claude.com/docs/en/sub-agents
 */
export function claudeMcpAccess(
  entries: readonly AgentMcpEntry[],
  tools: string[] | undefined,
  disallowedTools: string[] | undefined
): ClaudeMcpAccess {
  const access: ClaudeMcpAccess = { servers: [], denied: [], tools, disallowedTools };
  const deny: string[] = [];
  for (const entry of entries) {
    if (entry.unknownTransport === undefined) addEntry(access, entry, deny);
  }
  if (deny.length > 0) access.disallowedTools = [...new Set([...(disallowedTools ?? []), ...deny])];
  return access;
}
