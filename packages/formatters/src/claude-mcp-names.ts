import {
  limitKeys,
  matchesPattern,
  toolNamePart,
  writtenLimit,
  type AgentMcpEntry,
  type McpServerDefinition,
  type McpServerLimits,
} from './mcp-helpers.js';

/**
 * A server which the agent can have. Claude Code joins the server and the tool
 * with `__`, so `mcp__s__t__read` can be `t__read` of `s` or `read` of `s__t`.
 */
export interface NamedServer {
  name: string;
  /** What each tool name of the server starts with, such as `mcp__s__`. */
  prefix: string;
  /** The limits of the entry and of the top-level server. */
  limits: McpServerLimits[];
  isEntry: boolean;
}

/** Tools which the agent does not get, as their names can be of two servers. */
export interface UnclearMcpTools {
  server: string;
  other: string;
  /** The one of both whose limit takes the tools. */
  limited: string;
  tools: string[];
}

export function namedServers(
  entries: readonly AgentMcpEntry[],
  servers: readonly McpServerDefinition[]
): NamedServer[] {
  const names = new Set([...servers, ...entries].map((server) => server.name));
  return [...names].map((name) => {
    const entry = entries.find((candidate) => candidate.name === name);
    const defined = entry?.server ? undefined : servers.find((server) => server.name === name);
    const own = entry && (entry.server ?? entry.limits);
    return {
      name,
      prefix: `mcp__${toolNamePart(name)}__`,
      limits: [own, defined].filter((limits) => limits !== undefined),
      isEntry: entry !== undefined,
    };
  });
}

/** The limit of a list of limits which takes a tool of the server, if any. */
export function limitAgainst(limits: McpServerLimits, part: string): string | undefined {
  const { disabled, enabledTools, disabledTools } = limits;
  const isIn = (list: readonly string[]): boolean =>
    list.some((tool) => toolNamePart(tool) === part);
  if (disabled) return writtenLimit(limits, 'disabled');
  if (disabledTools && (disabledTools.includes('*') || isIn(disabledTools))) return 'disabledTools';
  if (!enabledTools || enabledTools.includes('*') || isIn(enabledTools)) return undefined;
  return 'enabledTools';
}

/** Whether a limit of the server takes the tool with this full name. */
function takes(server: NamedServer, tool: string): boolean {
  const part = tool.slice(server.prefix.length);
  return server.limits.some((limits) => limitAgainst(limits, part) !== undefined);
}

/** The tools which the limits of a server name, in full. */
function limitedTools({ prefix, limits }: NamedServer): string[] {
  const tools = limits.flatMap((own) => [
    ...(own.enabledTools ?? []),
    ...(own.disabledTools ?? []),
  ]);
  return tools.filter((tool) => !tool.includes('*')).map((tool) => prefix + toolNamePart(tool));
}

function isLonger(other: NamedServer, prefix: string): boolean {
  return other.prefix !== prefix && other.prefix.startsWith(prefix);
}

/**
 * Whether a name which starts like those of a server is of one with a longer
 * name. It is not clear when a limit of the shorter one names such a tool too.
 */
export function isOfLonger(tool: string, prefix: string, known: readonly NamedServer[]): boolean {
  const longer = known.filter((other) => isLonger(other, prefix) && tool.startsWith(other.prefix));
  if (longer.length === 0) return false;
  const shorter = known.filter((server) => server.prefix === prefix);
  return !shorter
    .flatMap(limitedTools)
    .some((named) => longer.some((other) => named.startsWith(other.prefix)));
}

/** Whether a limit of a server with a longer name takes a tool with this name. */
export function isTakenByLonger(
  tool: string,
  prefix: string,
  known: readonly NamedServer[]
): boolean {
  return known.some(
    (other) => isLonger(other, prefix) && tool.startsWith(other.prefix) && takes(other, tool)
  );
}

/**
 * The prefix which an entry for a whole server grants, such as `mcp__s` or
 * `mcp__s__*`. Claude Code reads `mcp__s__t` as one tool.
 */
export function wholePrefix(entry: string): string | undefined {
  const prefix = entry.endsWith('__*') ? entry.slice(0, -1) : `${entry}__`;
  const name = prefix.slice('mcp__'.length, -2);
  if (!prefix.startsWith('mcp__') || name === '' || prefix.includes('*')) return undefined;
  return entry.endsWith('__*') || !name.includes('__') ? prefix : undefined;
}

/**
 * Whether an entry for a whole server also grants the tools of this one, which
 * has a longer name. It does not when the limits of that server replace it.
 */
export function isGrantOfShorter(
  entry: string,
  prefix: string,
  known: readonly NamedServer[]
): boolean {
  const granted = wholePrefix(entry);
  if (granted === undefined || granted === prefix || !prefix.startsWith(granted)) return false;
  return !known.some(
    (server) =>
      server.isEntry &&
      server.prefix === granted &&
      server.limits.some((limits) => limits.disabled || limitKeys(limits).includes('enabledTools'))
  );
}

/** The entries whose names start like another server first, the longest before the others. */
export function longestFirst(
  entries: readonly AgentMcpEntry[],
  known: readonly NamedServer[]
): AgentMcpEntry[] {
  const prefixOf = (entry: AgentMcpEntry): string => `mcp__${toolNamePart(entry.name)}__`;
  const isLongerThanOne = (entry: AgentMcpEntry): boolean =>
    known.some(({ prefix }) => prefix !== prefixOf(entry) && prefixOf(entry).startsWith(prefix));
  const longer = entries
    .filter(isLongerThanOne)
    .sort((a, b) => prefixOf(b).length - prefixOf(a).length);
  return [...longer, ...entries.filter((entry) => !isLongerThanOne(entry))];
}

/** Whether the `tools` list of the author grants a tool. */
function isGranted(tool: string, allow: readonly string[] | undefined): boolean {
  if (!allow) return true;
  return allow.some((entry) => matchesPattern(tool, entry) || tool.startsWith(`${entry}__`));
}

/** The lost tools of two servers which a limit of only one of them takes. */
function unclearOfPair(
  shorter: NamedServer,
  longer: NamedServer,
  allow: readonly string[] | undefined,
  isLost: (tool: string) => boolean
): UnclearMcpTools[] {
  const named = limitedTools(shorter).filter((tool) => tool.startsWith(longer.prefix));
  const listed = (allow ?? []).filter((tool) => tool.startsWith(longer.prefix));
  const candidates = named.length > 0 ? [...new Set([...listed, ...named])] : [];
  const lost = candidates.filter((tool) => isGranted(tool, allow) && isLost(tool));
  const report = (limited: NamedServer, other: NamedServer): UnclearMcpTools[] => {
    const tools = lost.filter((tool) => takes(limited, tool) && !takes(other, tool));
    if (tools.length === 0) return [];
    return [{ server: shorter.name, other: longer.name, limited: limited.name, tools }];
  };
  return [...report(shorter, longer), ...report(longer, shorter)];
}

/**
 * Entries such as `mcp__s__t`, which mean the server `s__t`. Claude Code reads
 * them as the tool `t` of `s`, so the limits of `s` take them.
 */
function unclearWhole(
  shorter: NamedServer,
  longer: NamedServer,
  allow: readonly string[],
  kept: readonly string[]
): UnclearMcpTools[] {
  if (kept.some((tool) => tool.startsWith(longer.prefix))) return [];
  const tools = allow.filter(
    (tool) => `${tool}__` === longer.prefix && !kept.includes(tool) && takes(shorter, tool)
  );
  if (tools.length === 0) return [];
  return [{ server: shorter.name, other: longer.name, limited: shorter.name, tools }];
}

/** Tools which the agent loses to a limit of a server whose tools have the same names. */
export function unclearTools(
  known: readonly NamedServer[],
  allow: readonly string[] | undefined,
  kept: readonly string[] | undefined,
  isDenied: (tool: string) => boolean,
  isWholeDenied: (name: string) => boolean
): UnclearMcpTools[] {
  const asked = allow ?? [];
  const left = kept ?? [];
  const isLost = (tool: string): boolean =>
    isDenied(tool) || (kept !== undefined && !kept.includes(tool));
  // A server which is denied as a whole has a warning about the longer names
  const shorter = known.filter(({ name }) => !isWholeDenied(name));
  return shorter.flatMap((server) =>
    known
      .filter((other) => isLonger(other, server.prefix) && (server.isEntry || other.isEntry))
      .flatMap((other) => [
        ...unclearOfPair(server, other, allow, isLost),
        ...(isWholeDenied(other.name) ? [] : unclearWhole(server, other, asked, left)),
      ])
  );
}
