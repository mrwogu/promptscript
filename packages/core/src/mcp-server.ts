import { isTemplateExpression } from './template.js';
import type { Value } from './types/index.js';

/** Transports of an MCP server. */
export const MCP_TRANSPORTS: readonly string[] = ['stdio', 'http', 'sse'];

/** Names which tools use for the same transports. */
const TRANSPORT_ALIASES: ReadonlyMap<string, string> = new Map([
  ['local', 'stdio'],
  ['streamable-http', 'http'],
]);

const ALLOW_LIST_NAMES = ['enabledTools', 'enabled_tools', 'tools'];
const DENY_LIST_NAMES = ['disabledTools', 'disabled_tools'];

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The settings which Codex has for one tool. None of them turns a tool off. */
const TOOL_SETTINGS = new Set(['approval_mode', 'output_token_limit']);

/**
 * Whether `tools` holds the per-tool settings table of Codex, which is no allow
 * list: an object with the settings of one tool under each name. Another key,
 * such as `enabled`, is meant as a limit which no target would keep.
 */
export function isToolSettingsTable(value: unknown): boolean {
  const settings = isObject(value) ? Object.values(value) : [];
  return (
    settings.length > 0 &&
    settings.every((tool) => isObject(tool) && Object.keys(tool).every((k) => TOOL_SETTINGS.has(k)))
  );
}

/**
 * The names of the tool lists of a server config which cannot be read. A config
 * with one allows no tool, because a limit of it is not known.
 */
export function malformedToolLists(config: Readonly<Record<string, Value>>): string[] {
  return [...ALLOW_LIST_NAMES, ...DENY_LIST_NAMES].filter((name) => {
    const value = config[name];
    // `null` is a list which is not written
    if (value === undefined || value === null) return false;
    if (name === 'tools' && isToolSettingsTable(value)) return false;
    if (!Array.isArray(value)) return true;
    // A denied name which cannot be read would be allowed
    return (
      DENY_LIST_NAMES.includes(name) &&
      value.some((tool) => typeof tool !== 'string' && !isTemplateExpression(tool))
    );
  });
}

/**
 * One `enabledTools` and one `disabledTools` list for the names which a server
 * config can use, and `disabled` for `enabled: false`. Several allow lists keep
 * what all of them have, and deny lists add up, so the result never grants more
 * than the config.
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

  const malformed = malformedToolLists(merged);
  for (const name of malformed) delete merged[name];
  if (malformed.length > 0) merged['enabledTools'] = [];
  // `enabled` is the Codex name of the opposite of `disabled`. Off wins.
  if (merged['enabled'] === false) {
    merged['disabled'] = true;
    delete merged['enabled'];
  }
  const allow = take(ALLOW_LIST_NAMES);
  const [first, ...others] = allow.filter((list) => !list.includes('*'));
  const shared =
    first && others.reduce((kept, list) => kept.filter((t) => list.includes(t)), first);
  const enabled = shared ?? allow[0];
  if (enabled) merged['enabledTools'] = enabled;

  const deny = take(DENY_LIST_NAMES);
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
  const transport = server['transport'] ?? type;
  if (transport !== undefined) {
    const alias = typeof transport === 'string' ? TRANSPORT_ALIASES.get(transport) : undefined;
    server['transport'] = alias ?? transport;
  }
  if (command !== undefined) server['command'] = [command, args ?? []].flat();
  return server;
}

const REFERENCE = new RegExp(
  '^(?:(?:[Bb]earer|[Bb]asic|[Tt]oken) )?(?:' +
    [
      String.raw`\$\{(?:env:)?[A-Za-z_]\w*(?::-)?\}`,
      String.raw`\$[A-Z_][A-Z0-9_]*`,
      String.raw`\{\{\s*[\w.-]+\s*\}\}`,
      String.raw`\$\{\{\s*(?:secrets|vars)\.[A-Za-z_]\w*\s*\}\}`,
    ].join('|') +
    ')$'
);

/**
 * Whether a value of a server is a reference as a whole, also after a scheme
 * word. A default, as in `${NAME:-value}`, or any other text beside it is a
 * literal.
 */
export function isReferenceValue(value: string): boolean {
  return REFERENCE.test(value);
}
