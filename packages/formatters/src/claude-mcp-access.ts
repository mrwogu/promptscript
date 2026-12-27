import {
  copyOffKey,
  hasToolPattern,
  limitKeys,
  matchesPattern,
  toolNamePart,
  narrowServer,
  writtenLimit,
  type AgentMcpEntry,
  type McpServerDefinition,
  type McpServerLimits,
} from './mcp-helpers.js';
import {
  isGrantOfShorter,
  isOfLonger,
  isTakenByLonger,
  limitAgainst,
  longestFirst,
  namedServers,
  unclearTools,
  wholePrefix,
  type NamedServer,
  type UnclearMcpTools,
} from './claude-mcp-names.js';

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
  /** Tools which are lost as their names can be of two servers. */
  unclear: UnclearMcpTools[];
}

export interface DroppedMcpTools {
  server: string;
  tools: string[];
  /** The entry denies them itself. Else a `tools` list does not have them. */
  deniedByEntry?: boolean;
  /** The limit which takes them, when a limit and not the `tools` list does. */
  limit?: string;
  /** The pattern of the `tools` list which has them, but cannot be kept. */
  pattern?: string;
}

export interface SharedMcpName {
  server: string;
  other: string;
  /** The names differ, but the tool names of `other` start like those of `server`. */
  byPrefix?: boolean;
}

export interface DeniedMcpServer {
  server: string;
  field: 'disabled' | 'enabled: false' | 'enabledTools' | 'disabledTools';
  /**
   * `pattern`: the limit names a pattern, not only tools. `list`: there is no
   * `tools` list to narrow. `empty`: the list would have no entry left.
   * `shorter`: `grant` in the list is for a server with a shorter name.
   */
  reason: 'pattern' | 'list' | 'empty' | 'shorter';
  grant?: string;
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

/** Whether an entry of `tools` grants tools of the server which cannot be narrowed. */
function isBroad(tool: string, server: string, known: readonly NamedServer[]): boolean {
  if (wholePrefix(tool) !== undefined) return isGrantOfShorter(tool, `${server}__`, known);
  return grantOf(tool, server) === 'broad';
}

/** The limit which `tools` and `disallowedTools` cannot keep, if any. */
function unkeptLimit(
  limits: McpServerLimits,
  allow: readonly string[] | undefined,
  server: string,
  known: readonly NamedServer[]
): 'enabledTools' | 'disabledTools' | undefined {
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  if (hasToolPattern(limits.disabledTools)) return 'disabledTools';
  if (!enabled) return undefined;
  const narrows = allow?.every((tool) => !isBroad(tool, server, known)) ?? false;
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
  defined: McpServerDefinition | undefined,
  known: readonly NamedServer[]
): string[] {
  const prefix = `${server}__`;
  const others = allow.filter(
    (tool) => grantOf(tool, server) !== 'server' || isOfLonger(tool, prefix, known)
  );
  const all = allow.includes(server) || allow.includes(`${server}__*`);
  const allowed = enabled
    .filter((tool) => allowedByServer(defined, tool))
    .map((tool) => `${server}__${toolNamePart(tool)}`)
    .filter((tool) => all || allow.includes(tool))
    .filter((tool) => !isTakenByLonger(tool, prefix, known));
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
  const narrowed = narrowServer(defined, entry.limits);
  const { disabled, disabledTools } = narrowed;
  const enabledTools = entry.limits.enabledTools ?? defined.enabledTools;
  const limits = { disabled, enabledTools, disabledTools };
  copyOffKey(narrowed, limits);
  return limits;
}

/** Why a limit cannot be kept. `grant` is an entry for a server with a shorter name. */
function unkeptRecord(
  server: string,
  field: 'enabledTools' | 'disabledTools',
  isPattern: boolean,
  grant: string | undefined
): DeniedMcpServer {
  if (isPattern) return { server, field, reason: 'pattern' };
  return grant ? { server, field, reason: 'shorter', grant } : { server, field, reason: 'list' };
}

/** Deny rules of the limits of one entry, and what is left of its server. */
function addEntry(
  access: ClaudeMcpAccess,
  entry: AgentMcpEntry,
  deny: Map<string, string[]>,
  defined: McpServerDefinition | undefined,
  known: readonly NamedServer[]
): void {
  const limits = effectiveLimits(entry, defined);
  const server = `mcp__${toolNamePart(entry.name)}`;
  const enabled = limitKeys(limits).includes('enabledTools') ? limits.enabledTools : undefined;
  const disabledAll =
    limits.disabled || enabled?.length === 0 || (limits.disabledTools?.includes('*') ?? false);
  const unkept = disabledAll ? undefined : unkeptLimit(limits, access.tools, server, known);
  const narrowed =
    !disabledAll && !unkept && enabled && access.tools
      ? narrowAllowList(access.tools, server, enabled, defined, known)
      : undefined;

  if (unkept) {
    const grant = access.tools?.find((tool) => isGrantOfShorter(tool, `${server}__`, known));
    access.denied.push(unkeptRecord(entry.name, unkept, hasToolPattern(limits[unkept]), grant));
  }
  // A `tools` list without entries is left out of the file, which grants every tool
  if (narrowed?.length === 0) {
    access.denied.push({ server: entry.name, field: 'enabledTools', reason: 'empty' });
  }
  if (disabledAll || unkept || narrowed?.length === 0) {
    deny.set(entry.name, [wholeServerRule(entry.name)]);
    return;
  }
  if (narrowed) access.tools = narrowed;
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

/** Whether the rule which denies a whole server covers an entry of the `tools` list. */
function isDeniedWith(name: string, tool: string, deny: ReadonlyMap<string, string[]>): boolean {
  const whole = deny.get(name)?.includes(wholeServerRule(name)) ?? false;
  return whole && grantOf(tool, `mcp__${toolNamePart(name)}`) === 'server';
}

/** Whether a deny rule covers an entry of the `tools` list. */
function isDenied(tool: string, deny: ReadonlyMap<string, string[]>): boolean {
  return [...deny].some(([name, rules]) => rules.includes(tool) || isDeniedWith(name, tool, deny));
}

/** Which limit of the entry or of the top-level server takes a tool. */
function lossCause(
  entry: AgentMcpEntry,
  defined: McpServerDefinition | undefined,
  part: string
): string | undefined {
  const own = limitAgainst(entry.server ?? entry.limits, part);
  if (own !== undefined) return `"${own}" of the entry`;
  const top = defined && limitAgainst(defined, part);
  return top === undefined ? undefined : `"${top}" in @mcpServers`;
}

/**
 * The tools of a server which the agent asks for and does not get: those which
 * its `tools` list names, and those which the entry enables but the list does
 * not have. An agent which gets none of a server it only names loses the tools
 * which the server offers.
 */
function lostTools(
  entry: AgentMcpEntry,
  defined: McpServerDefinition | undefined,
  allow: readonly string[],
  listed: readonly string[],
  deny: ReadonlyMap<string, string[]>,
  known: readonly NamedServer[],
  unclear: readonly string[]
): string[] {
  const prefix = `mcp__${toolNamePart(entry.name)}__`;
  const kept = listed.filter((tool) => !isDenied(tool, deny));
  // A server such as `s__t` has names which also start like those of `s`
  const isOther = (tool: string): boolean =>
    unclear.includes(tool) ||
    isOfLonger(tool, prefix, known) ||
    known.some((other) => other.prefix !== prefix && other.prefix === `${tool}__`);
  const others = [...deny.keys()].filter((name) => name !== entry.name);
  const named = allow
    .filter((tool) => tool.startsWith(prefix) && tool !== `${prefix}*` && !isOther(tool))
    .map((tool) => tool.slice(prefix.length))
    .filter((part) => !kept.includes(`${prefix}${part}`))
    // The warning about the names which both servers share says this
    .filter((part) => !others.some((name) => isDeniedWith(name, `${prefix}${part}`, deny)));
  // A server denied as a whole is off or already reported
  if (deny.get(entry.name)?.includes(wholeServerRule(entry.name))) return named;
  const limits = entry.server ?? entry.limits;
  const enabled = limits.enabledTools ?? [];
  const unlisted = (enabled.includes('*') ? [] : enabled)
    .map(toolNamePart)
    .filter((part) => !listed.includes(`${prefix}${part}`))
    .filter((part) => !unclear.includes(`${prefix}${part}`));
  const lost = [...new Set([...named, ...unlisted])];
  const isLimited = limitKeys(limits).length > 0;
  const hasTool = kept.some((tool) => tool.startsWith(prefix) && !isOfLonger(tool, prefix, known));
  if (lost.length > 0 || isLimited || hasTool) return lost;
  const offered = defined?.enabledTools?.filter((tool) => tool !== '*') ?? [];
  return offered.filter((tool) => limitAgainst(defined!, toolNamePart(tool)) === undefined);
}

/** Record the tools of one server which the agent loses, one record per cause. */
function reportLost(
  access: ClaudeMcpAccess,
  entry: AgentMcpEntry,
  defined: McpServerDefinition | undefined,
  allow: readonly string[],
  deny: ReadonlyMap<string, string[]>,
  known: readonly NamedServer[]
): void {
  // Such a server is already reported as one which gives no tool at all
  const isReported = access.denied.some(
    (denied) => denied.server === entry.name && denied.reason !== 'empty'
  );
  if (isReported) return;
  const causes = new Map<string, DroppedMcpTools>();
  const unclear = access.unclear.flatMap(({ tools }) => tools);
  for (const tool of lostTools(entry, defined, allow, access.tools ?? [], deny, known, unclear)) {
    const limit = lossCause(entry, defined, tool);
    const full = `mcp__${toolNamePart(entry.name)}__${tool}`;
    const pattern = limit
      ? undefined
      : allow.find((other) => other.includes('*') && matchesPattern(full, other));
    const key = limit ?? pattern ?? '';
    const record = causes.get(key) ?? {
      server: entry.name,
      tools: [],
      ...(limit ? { limit } : {}),
      ...(pattern ? { pattern } : {}),
    };
    record.tools.push(tool);
    causes.set(key, record);
  }
  access.dropped.push(...causes.values());
}

/** The denied servers, when the deny rules leave nothing of the `tools` list. */
function reportEmptied(
  access: ClaudeMcpAccess,
  entries: readonly AgentMcpEntry[],
  servers: readonly McpServerDefinition[],
  deny: ReadonlyMap<string, string[]>
): void {
  const allow = access.tools ?? [];
  if (allow.length === 0 || !allow.every((tool) => isDenied(tool, deny))) return;
  for (const entry of entries) {
    const rules = deny.get(entry.name);
    if (!rules || access.denied.some((denied) => denied.server === entry.name)) continue;
    const defined = entry.server ? undefined : servers.find((s) => s.name === entry.name);
    const limits = effectiveLimits(entry, defined);
    let field = writtenLimit(limits, 'disabled') as DeniedMcpServer['field'];
    if (!limits.disabled) {
      field = limits.enabledTools?.length === 0 ? 'enabledTools' : 'disabledTools';
    }
    access.denied.push({ server: entry.name, field, reason: 'empty' });
  }
}

/**
 * The other servers which the deny rules of a server also match. A rule for a
 * whole `reports` server also covers the tools of `reports__v2`.
 */
function sharedNames(
  deny: ReadonlyMap<string, readonly string[]>,
  names: readonly string[]
): SharedMcpName[] {
  return [...deny].flatMap(([server, rules]) => {
    const part = toolNamePart(server);
    const isWhole = rules.includes(wholeServerRule(server));
    return names.flatMap((other): SharedMcpName[] => {
      if (other === server) return [];
      if (toolNamePart(other) === part) return [{ server, other }];
      const covered = isWhole && toolNamePart(other).startsWith(`${part}__`);
      return covered ? [{ server, other, byPrefix: true }] : [];
    });
  });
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
    unclear: [],
    tools,
    disallowedTools,
  };
  const known = namedServers(entries, servers);
  const found = new Map<string, string[]>();
  for (const entry of longestFirst(entries, known)) {
    // A server of this name can be inherited, so an entry left out denies it
    if (entry.unknownTransport !== undefined) {
      found.set(entry.name, [wholeServerRule(entry.name)]);
      continue;
    }
    const defined = entry.server ? undefined : servers.find((s) => s.name === entry.name);
    addEntry(access, entry, found, defined, known);
  }
  const order = entries.map((entry) => entry.name);
  access.servers.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const deny = new Map([...found].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b)));
  access.unclear = unclearTools(
    known,
    tools,
    access.tools,
    (tool) => isDenied(tool, deny),
    (name) => deny.get(name)?.includes(wholeServerRule(name)) ?? false
  );
  for (const entry of entries) {
    // Without a `tools` list the agent asks for no tool by name
    if (entry.unknownTransport !== undefined || !tools) continue;
    const defined = entry.server ? undefined : servers.find((s) => s.name === entry.name);
    reportLost(access, entry, defined, tools, deny, known);
  }
  reportEmptied(access, entries, servers, deny);
  if (deny.size > 0) {
    const rules = [...deny.values()].flat();
    access.disallowedTools = [...new Set([...(disallowedTools ?? []), ...rules])];
    access.shared = sharedNames(
      deny,
      known.map(({ name }) => name)
    );
  }
  return access;
}
