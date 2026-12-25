import type { Value } from './types/index.js';

/** Transports of an MCP server. */
export const MCP_TRANSPORTS: readonly string[] = ['stdio', 'http', 'sse'];

/** Names which tools use for the same transports. */
const TRANSPORT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['local', 'stdio'],
  ['streamable-http', 'http'],
]);

/**
 * Put the server config of an agent under the names of `@mcpServers`: `type`
 * is `transport`, `command` with `args` is one list and `tools` is
 * `enabledTools`.
 */
export function normalizeMcpServerConfig(
  config: Readonly<Record<string, Value>>
): Record<string, Value> {
  const { type, command, args, tools, ...rest } = config;
  const server: Record<string, Value> = rest;
  const transport = server['transport'] ?? type;
  if (transport !== undefined) {
    const alias = typeof transport === 'string' ? TRANSPORT_ALIASES.get(transport) : undefined;
    server['transport'] = alias ?? transport;
  }
  if (command !== undefined) server['command'] = [command, args ?? []].flat();
  if (tools !== undefined) server['enabledTools'] ??= tools;
  return server;
}
