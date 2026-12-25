import {
  hasToolPattern,
  limitKeys,
  narrowServer,
  type AgentMcpEntry,
  type McpServerDefinition,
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
  /** Enabled tools which the narrowed `tools` list does not get. */
  dropped: DroppedMcpTools[];
  /** Denied names which Claude Code writes like the name of another server. */
  shared: SharedMcpName[];
}

export interface DroppedMcpTools {
  server: string;
  tools: string[];
  /** The entry denies them itself. Else a `tools` list does not have them. */
  deniedByEntry?: boolean;
}

export interface SharedMcpName {
  server: string;
  other: string;
}

export interface DeniedMcpServer {
  server: string;
  field: 'disabled' | 'enabledTools' | 'disabledTools';
  /**
   * `pattern`: the limit names a pattern, not only tools. `list`: there is no
   * `tools` list to narrow. `empty`: the list would have no entry left.
   */
  reason: 'pattern' | 'list' | 'empty';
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
): 'enabledTools' | 'disabledTools' | undefined {
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  if (hasToolPattern(limits.disabledTools)) return 'disabledTools';
  if (!enabled) return undefined;
  const narrows = allow?.every((tool) => grantOf(tool, server) !== 'broad') ?? false;
  return narrows && !hasToolPattern(enabled) ? undefined : 'enabledTools';
}

/** Whether a list of the top-level server, if it has one, leaves the tool usable. */
function allowedByServer(defined: McpServerDefinition | undefined, tool: string): boolean {
  if (!defined) return true;
  const { disabled, enabledTools, disabledTools } = defined;
  if (disabled || hasToolPattern(disabledTools) || disabledTools?.includes(tool)) return false;
  return !enabledTools || enabledTools.includes('*') || enabledTools.includes(tool);
}

/**
 * The `tools` list with the enabled tools of the server which the list already
 * grants, so that it never gets wider.
 */
function narrowAllowList(
  allow: readonly string[],
  server: string,
  enabled: readonly string[],
  defined: McpServerDefinition | undefined
): string[] {
  const others = allow.filter((tool) => grantOf(tool, server) === 'none');
  const all = allow.includes(server) || allow.includes(`${server}__*`);
  const allowed = enabled
    .filter((tool) => allowedByServer(defined, tool))
    .map((tool) => `${server}__${toolNamePart(tool)}`)
    .filter((tool) => all || allow.includes(tool));
  return [...new Set([...others, ...allowed])];
}

/** The deny rule of a whole server. A bare name with `__` or a final `_` reads as another one. */
function wholeServerRule(name: string): string {
  const part = toolNamePart(name);
  const isAmbiguous = part.includes('__') || part.endsWith('_');
  return isAmbiguous ? `mcp__${part}__*` : `mcp__${part}`;
}

/** The limits of the top-level server which an entry names, with its own. */
function effectiveLimits(
  entry: AgentMcpEntry,
  defined: McpServerDefinition | undefined
): McpServerLimits {
  if (entry.server) return entry.server;
  if (!defined) return entry.limits;
  // The allow list of the server is checked against the one of the entry later
  const { disabled, disabledTools } = narrowServer(defined, entry.limits);
  const enabledTools = entry.limits.enabledTools ?? defined.enabledTools;
  return { disabled, enabledTools, disabledTools };
}

/** The enabled tools of an entry which the narrowed list does not have. */
function lostTools(
  enabled: readonly string[],
  narrowed: readonly string[],
  server: string
): string[] {
  return enabled.filter((tool) => !narrowed.includes(`${server}__${toolNamePart(tool)}`));
}

/**
 * What the agent loses when only the top-level server limits it: the tools
 * which its list names, or every enabled one when none is left.
 */
function unkeptNames(
  allow: readonly string[],
  narrowed: readonly string[],
  server: string,
  enabled: readonly string[],
  defined: McpServerDefinition | undefined
): string[] {
  const prefix = `${server}__`;
  const named = allow.filter(
    (tool) => tool.startsWith(prefix) && !tool.includes('*') && !narrowed.includes(tool)
  );
  if (named.length > 0) return named.map((tool) => tool.slice(prefix.length));
  if (narrowed.some((tool) => tool.startsWith(prefix))) return [];
  return enabled.filter((tool) => allowedByServer(defined, tool));
}

/** Set the narrowed `tools` list and record what the agent loses with it. */
function keepTools(
  access: ClaudeMcpAccess,
  entry: AgentMcpEntry,
  server: string,
  narrowed: string[],
  enabled: readonly string[],
  defined: McpServerDefinition | undefined
): void {
  const own = (entry.server ?? entry.limits).enabledTools;
  const lost = own
    ? lostTools(own, narrowed, server)
    : unkeptNames(access.tools ?? [], narrowed, server, enabled, defined);
  if (lost.length > 0) access.dropped.push({ server: entry.name, tools: lost });
  access.tools = narrowed;
}

/** Deny rules of the limits of one entry, and what is left of its server. */
function addEntry(
  access: ClaudeMcpAccess,
  entry: AgentMcpEntry,
  deny: Map<string, string[]>,
  defined: McpServerDefinition | undefined
): void {
  const limits = effectiveLimits(entry, defined);
  const server = `mcp__${toolNamePart(entry.name)}`;
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  const disabledAll =
    limits.disabled || enabled?.length === 0 || (limits.disabledTools?.includes('*') ?? false);
  const unkept = disabledAll ? undefined : unkeptLimit(limits, access.tools, server);
  const narrowed =
    !disabledAll && !unkept && enabled && access.tools
      ? narrowAllowList(access.tools, server, enabled, defined)
      : undefined;

  if (unkept) {
    const reason = hasToolPattern(limits[unkept]) ? 'pattern' : 'list';
    access.denied.push({ server: entry.name, field: unkept, reason });
  }
  // A `tools` list without entries is left out of the file, which grants every tool
  if (narrowed?.length === 0) {
    access.denied.push({ server: entry.name, field: 'enabledTools', reason: 'empty' });
  }
  if (disabledAll || unkept || narrowed?.length === 0) {
    deny.set(entry.name, [wholeServerRule(entry.name)]);
    return;
  }
  if (narrowed && enabled) keepTools(access, entry, server, narrowed, enabled, defined);
  const tools = limits.disabledTools ?? [];
  if (tools.length > 0) {
    deny.set(
      entry.name,
      tools.map((tool) => `${server}__${toolNamePart(tool)}`)
    );
  }
  access.servers.push(
    entry.server ? { ...entry, server: { ...entry.server, enabledTools: undefined } } : entry
  );
}

/** The denied servers, when the agent's `tools` list names nothing else. */
function reportEmptied(
  access: ClaudeMcpAccess,
  entries: readonly AgentMcpEntry[],
  deny: ReadonlyMap<string, string[]>
): void {
  const whole = entries
    .map((entry) => entry.name)
    .filter((name) => deny.get(name)?.includes(wholeServerRule(name)));
  const isOf = (tool: string, name: string): boolean =>
    grantOf(tool, `mcp__${toolNamePart(name)}`) === 'server';
  const allow = access.tools ?? [];
  if (allow.length === 0 || !allow.every((tool) => whole.some((name) => isOf(tool, name)))) return;
  for (const server of whole) {
    const isReported = access.denied.some((denied) => denied.server === server);
    if (!isReported) access.denied.push({ server, field: 'disabled', reason: 'empty' });
  }
}

/** The other servers which a deny rule of a server also matches. */
function sharedNames(denied: Iterable<string>, names: readonly string[]): SharedMcpName[] {
  return [...denied].flatMap((server) =>
    names
      .filter((other) => other !== server && toolNamePart(other) === toolNamePart(server))
      .map((other) => ({ server, other }))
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
  disallowedTools: string[] | undefined,
  servers: readonly McpServerDefinition[] = []
): ClaudeMcpAccess {
  const access: ClaudeMcpAccess = {
    servers: [],
    denied: [],
    dropped: [],
    shared: [],
    tools,
    disallowedTools,
  };
  const deny = new Map<string, string[]>();
  for (const entry of entries) {
    // A server of this name can be inherited, so an entry left out denies it
    if (entry.unknownTransport !== undefined) {
      deny.set(entry.name, [wholeServerRule(entry.name)]);
      continue;
    }
    const defined = entry.server ? undefined : servers.find((s) => s.name === entry.name);
    addEntry(access, entry, deny, defined);
  }
  reportEmptied(access, entries, deny);
  if (deny.size > 0) {
    const rules = [...deny.values()].flat();
    access.disallowedTools = [...new Set([...(disallowedTools ?? []), ...rules])];
    const names = [...new Set([...servers, ...entries].map((s) => s.name))];
    access.shared = sharedNames(deny.keys(), names);
  }
  return access;
}
