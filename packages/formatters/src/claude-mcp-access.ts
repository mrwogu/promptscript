import {
  hasToolPattern,
  limitKeys,
  type AgentMcpEntry,
  type McpServerLimits,
} from './mcp-helpers.js';

/** What a Claude subagent file says about the MCP servers of the agent. */
export interface ClaudeMcpAccess {
  /** The servers to list in `mcpServers`. */
  servers: AgentMcpEntry[];
  tools?: string[];
  disallowedTools?: string[];
  /** Servers denied as a whole, although only some of their tools were limited. */
  denied: DeniedMcpServer[];
}

export interface DeniedMcpServer {
  server: string;
  field: 'enabledTools' | 'disabledTools';
  /** The limit names a pattern, not only tools. */
  pattern: boolean;
}

/** Claude Code puts `_` for other characters in the names of MCP tools. */
function toolNamePart(name: string): string {
  return name.replaceAll(/[^\w-]/g, '_');
}

/**
 * Whether an entry of `tools` can grant a tool of the server: its own names
 * and patterns, or a pattern which also matches tools outside the server.
 */
function grantOf(tool: string, server: string): 'none' | 'server' | 'broad' {
  const prefix = `${server}__`;
  if (tool === server || tool.startsWith(prefix)) return 'server';
  const star = tool.indexOf('*');
  return star >= 0 && prefix.startsWith(tool.slice(0, star)) ? 'broad' : 'none';
}

/** The limit which `tools` and `disallowedTools` cannot keep, if any. */
function unkeptLimit(
  limits: McpServerLimits,
  allow: readonly string[] | undefined,
  server: string
): DeniedMcpServer['field'] | undefined {
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  if (hasToolPattern(limits.disabledTools)) return 'disabledTools';
  if (!enabled) return undefined;
  const narrows = allow?.every((tool) => grantOf(tool, server) !== 'broad') ?? false;
  return narrows && !hasToolPattern(enabled) ? undefined : 'enabledTools';
}

/** The `tools` list with only the enabled tools of the server. */
function narrowAllowList(
  allow: readonly string[],
  server: string,
  enabled: readonly string[]
): string[] {
  const others = allow.filter((tool) => grantOf(tool, server) === 'none');
  const allowed = enabled.map((tool) => `${server}__${toolNamePart(tool)}`);
  return [...new Set([...others, ...allowed])];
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
  const server = `mcp__${toolNamePart(entry.name)}`;
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  const disabledAll =
    limits.disabled || enabled?.length === 0 || (limits.disabledTools?.includes('*') ?? false);
  const unkept = disabledAll ? undefined : unkeptLimit(limits, access.tools, server);

  if (disabledAll || unkept) {
    deny.push(wholeServerRule(entry.name));
    if (unkept) {
      const pattern = hasToolPattern(limits[unkept]);
      access.denied.push({ server: entry.name, field: unkept, pattern });
    }
    return;
  }
  if (enabled && access.tools) access.tools = narrowAllowList(access.tools, server, enabled);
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
    // A server of this name can be inherited, so an entry left out denies it
    if (entry.unknownTransport === undefined) addEntry(access, entry, deny);
    else deny.push(wholeServerRule(entry.name));
  }
  if (deny.length > 0) access.disallowedTools = [...new Set([...(disallowedTools ?? []), ...deny])];
  return access;
}
