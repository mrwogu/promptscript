import type { Value } from './types/index.js';

/** Transports of an MCP server. */
export const MCP_TRANSPORTS: readonly string[] = ['stdio', 'http', 'sse'];

/** Names which tools use for the same transports. */
const TRANSPORT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['local', 'stdio'],
  ['streamable-http', 'http'],
]);

/**
 * One `enabledTools` and one `disabledTools` list for the names which a server
 * config can use. Several allow lists keep what all of them have, and deny
 * lists add up, so the result never grants more than the config.
 */
export function mergeToolLists(config: Readonly<Record<string, Value>>): Record<string, Value> {
  const merged: Record<string, Value> = { ...config };
  const take = (keys: readonly string[]): Value[][] =>
    keys.flatMap((key) => {
      const list = merged[key];
      if (!Array.isArray(list)) return [];
      delete merged[key];
      return [list];
    });

  const allow = take(['enabledTools', 'enabled_tools', 'tools']);
  const [first, ...others] = allow.filter((list) => !list.includes('*'));
  const shared =
    first && others.reduce((kept, list) => kept.filter((t) => list.includes(t)), first);
  const enabled = shared ?? allow[0];
  if (enabled) merged['enabledTools'] = enabled;

  const deny = take(['disabledTools', 'disabled_tools']);
  if (deny.length > 0) merged['disabledTools'] = [...new Set(deny.flat())];
  return merged;
}

/**
 * Put the server config of an agent under the names of `@mcpServers`: `type`
 * is `transport`, `command` with `args` is one list and `tools` is
 * `enabledTools`.
 */
export function normalizeMcpServerConfig(
  config: Readonly<Record<string, Value>>
): Record<string, Value> {
  const { type, command, args, ...server } = mergeToolLists(config);
  // `tools` which is no list is kept for the check of `enabledTools`
  const { tools } = server;
  delete server['tools'];
  const transport = server['transport'] ?? type;
  if (transport !== undefined) {
    const alias = typeof transport === 'string' ? TRANSPORT_ALIASES.get(transport) : undefined;
    server['transport'] = alias ?? transport;
  }
  if (command !== undefined) server['command'] = [command, args ?? []].flat();
  if (tools !== undefined) server['enabledTools'] ??= tools;
  return server;
}
