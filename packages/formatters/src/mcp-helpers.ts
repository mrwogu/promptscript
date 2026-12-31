import {
  isReferenceValue,
  MCP_TRANSPORTS,
  malformedToolLists,
  mergeToolLists,
  normalizeMcpServerConfig,
  plainName,
  plainValue,
  plainWord,
  type Block,
  type Program,
  type Value,
} from '@promptscript/core';
import { escapeTomlString, tomlKey } from './toml.js';
import { yamlDoubleQuotedScalar, yamlScalarKeptIfExact } from './yaml-scalar.js';
import { nameList, textField } from './text-field.js';

/**
 * MCP server transport type.
 */
export type McpTransport = 'stdio' | 'http' | 'sse';

/**
 * A parsed MCP server definition from the @mcpServers block.
 */
export interface McpServerDefinition {
  /** Server name (key from @mcpServers block). */
  name: string;
  /** Transport type. */
  transport: McpTransport;
  /** Command for stdio transport. */
  command?: string[];
  /** Working directory of the process for stdio transport. Only Codex gets it. */
  cwd?: string;
  /** URL for http/sse transport. */
  url?: string;
  /** HTTP headers for http/sse transport. */
  headers?: Record<string, string>;
  /** Environment variables for stdio transport. */
  env?: Record<string, string>;
  /** Variables which env keys read, from `{ fromEnv: "NAME" }`. */
  envFrom?: Record<string, string>;
  /** Whether the server is disabled. */
  disabled?: boolean;
  /** Enabled tools allowlist. */
  enabledTools?: string[];
  /** Disabled tools blocklist. */
  disabledTools?: string[];
  /** Per-server timeout in milliseconds. */
  timeoutMs?: number;
}

/**
 * The keys of a server in `@mcpServers` which the extraction reads. A new property of the
 * definition fails the type check until it is listed here.
 *
 * @internal Editors offer the same fields.
 */
export const MCP_SERVER_FIELDS = {
  transport: true,
  command: true,
  args: true,
  cwd: true,
  url: true,
  headers: true,
  env: true,
  enabled: true,
  disabled: true,
  enabledTools: true,
  disabledTools: true,
  timeoutMs: true,
} satisfies Record<
  Exclude<keyof McpServerDefinition, 'name' | 'envFrom'> | 'args' | 'enabled',
  true
>;

/**
 * Find the @mcpServers block in an AST.
 */
export function findMcpServersBlock(ast: Program): Block | undefined {
  return ast.blocks.find((b) => b.name === 'mcpServers');
}

/** An env value is always text. A list, a map or `null` is none. */
export function envText(value: unknown): string | undefined {
  return ['string', 'number', 'boolean'].includes(typeof value) ? String(value) : undefined;
}

/** Fixed `env` values of a server and the keys which read a variable. */
function readEnv(server: McpServerDefinition, env: Value | undefined): void {
  if (!env || typeof env !== 'object' || Array.isArray(env)) return;
  server.env = {};
  for (const [key, value] of Object.entries(env as Record<string, Value>)) {
    const text = envText(value);
    if (text !== undefined) server.env[key] = text;
    const variable = (value as { fromEnv?: unknown } | null)?.fromEnv;
    if (typeof variable === 'string') server.envFrom = { ...server.envFrom, [key]: variable };
  }
}

function commandList(command: readonly Value[], args: Value | undefined): string[] {
  const list = [...command, ...(Array.isArray(args) ? args : [])];
  return list.filter((part): part is string => typeof part === 'string');
}

/**
 * The limits which `enabled: false` turned off. Kept beside the objects, as
 * targets write every key which a server definition has.
 */
const OFF_BY_ENABLED = new WeakSet<McpServerLimits>();

function rememberOffKey(limits: McpServerLimits, config: Record<string, Value>): void {
  if (config['enabled'] === false) OFF_BY_ENABLED.add(limits);
}

/** Keep the written off key on a copy of some limits. */
export function copyOffKey(from: McpServerLimits, to: McpServerLimits): void {
  if (OFF_BY_ENABLED.has(from)) OFF_BY_ENABLED.add(to);
}

/**
 * Extract MCP server definitions from a parsed @mcpServers block.
 */
export function extractMcpServers(mcpServersBlock: {
  content: { type: string; properties?: Record<string, Value> };
}): McpServerDefinition[] {
  if (mcpServersBlock.content.type !== 'ObjectContent' || !mcpServersBlock.content.properties) {
    return [];
  }

  const servers: McpServerDefinition[] = [];

  for (const [name, value] of Object.entries(mcpServersBlock.content.properties)) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    // No file can say "no tool" for every target, so the server is left out
    if (malformedToolLists(value as Record<string, Value>).length > 0) continue;
    const obj = mergeToolLists(value as Record<string, Value>);

    const transport = obj['transport'];
    const command = obj['command'];
    const url = obj['url'];

    // Determine transport: explicit, or infer from fields
    let inferredTransport: McpTransport;
    if (typeof transport === 'string') {
      inferredTransport = transport as McpTransport;
    } else if (Array.isArray(command)) {
      inferredTransport = 'stdio';
    } else if (typeof url === 'string') {
      inferredTransport = 'http';
    } else {
      continue; // Cannot determine transport
    }

    const server: McpServerDefinition = {
      name,
      transport: inferredTransport,
    };

    if (Array.isArray(command)) server.command = commandList(command, obj['args']);

    const cwd = obj['cwd'];
    if (typeof cwd === 'string' && inferredTransport === 'stdio') server.cwd = cwd;

    if (typeof url === 'string') {
      server.url = url;
    }

    const headers = obj['headers'];
    if (headers && typeof headers === 'object' && !Array.isArray(headers)) {
      server.headers = {};
      for (const [k, v] of Object.entries(headers as Record<string, Value>)) {
        if (typeof v === 'string') server.headers[k] = v;
      }
    }

    readEnv(server, obj['env']);

    const disabled = obj['disabled'];
    if (typeof disabled === 'boolean') server.disabled = disabled;
    rememberOffKey(server, value as Record<string, Value>);

    const enabledTools = obj['enabledTools'];
    if (Array.isArray(enabledTools)) {
      server.enabledTools = enabledTools.filter((t): t is string => typeof t === 'string');
    }

    const disabledTools = obj['disabledTools'];
    if (Array.isArray(disabledTools)) {
      server.disabledTools = disabledTools.filter((t): t is string => typeof t === 'string');
    }

    const timeoutMs = obj['timeoutMs'];
    // Codex refuses a negative timeout, and no tool can use zero
    if (typeof timeoutMs === 'number' && timeoutMs > 0) server.timeoutMs = timeoutMs;

    servers.push(server);
  }

  return servers;
}

/**
 * The top-level servers as limits of the agents which name them. A server which
 * no output writes, because a tool list of it cannot be read, is disabled here.
 */
export function definedMcpServers(block: {
  content: { type: string; properties?: Record<string, Value> };
}): McpServerDefinition[] {
  const unreadable = Object.entries(block.content.properties ?? {}).filter(
    ([, value]) =>
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      malformedToolLists(value as Record<string, Value>).length > 0
  );
  return [
    ...extractMcpServers(block),
    ...unreadable.map(([name]) => ({ name, transport: 'stdio' as const, disabled: true })),
  ];
}

/** The fields of a server which limit what an agent may do with it. */
export type McpServerLimits = Pick<
  McpServerDefinition,
  'disabled' | 'enabledTools' | 'disabledTools'
>;

/** One server of the `mcpServers` field of an agent. */
export interface AgentMcpEntry {
  name: string;
  /** The config the entry has itself. Without it the entry names a server. */
  server?: McpServerDefinition;
  /** Limits of an entry which names a server. */
  limits: McpServerLimits;
  /** Keys of the entry which `server` or `limits` do not hold. */
  otherKeys: string[];
  /** The `timeout` of an inline config, which is the native name of Claude. */
  nativeTimeout?: number;
  /**
   * A transport which no target has, as a message may repeat it, or an empty text. The entry must
   * not be written.
   */
  unknownTransport?: string;
}

/** The shortest `timeout` which Claude Code documents for an MCP server. */
export const CLAUDE_MIN_TIMEOUT_MS = 1000;

/** A value of an `mcpServers` object which says nothing about its server. */
export function isUnreadableMcpEntry(config: unknown): boolean {
  if (typeof config === 'boolean') return false;
  return typeof config !== 'object' || config === null || Array.isArray(config);
}

/** Keys of an entry which `limits` holds. */
const LIMIT_KEYS: ReadonlySet<string> = new Set([
  'disabled',
  'enabledTools',
  'tools',
  'enabled_tools',
  'disabledTools',
  'disabled_tools',
]);

/** Keys of an inline server config, under PromptScript and native names. */
const INLINE_SERVER_KEYS: ReadonlySet<string> = new Set([
  ...LIMIT_KEYS,
  'transport',
  'type',
  'command',
  'args',
  'url',
  'headers',
  'env',
  'timeoutMs',
]);

/** `enabled` is read as `disabled` when false, and true is the default. */
function isKnownKey(
  keys: ReadonlySet<string>,
  config: Record<string, Value>,
  key: string
): boolean {
  return keys.has(key) || (key === 'enabled' && typeof config[key] === 'boolean');
}

/** An `mcpServers` object holds the server configs themselves, not only names. */
export function isInlineServerMap(
  mcpServers: Value | undefined
): mcpServers is Record<string, Value> {
  const isList = textField(mcpServers) !== undefined || Array.isArray(mcpServers);
  return !isList && mcpServers !== null && typeof mcpServers === 'object';
}

/** Read the `mcpServers` field of an agent: a list of names or an object. */
export function parseAgentMcpEntries(mcpServers: Value | undefined): AgentMcpEntry[] {
  if (!isInlineServerMap(mcpServers)) {
    return nameList(mcpServers).map((name) => ({ name, limits: {}, otherKeys: [] }));
  }
  const entries = plainValue(mcpServers) as Record<string, unknown>;
  return Object.entries(entries).flatMap(([name, config]): AgentMcpEntry[] => {
    if (isUnreadableMcpEntry(config)) return [];
    if (typeof config === 'boolean') {
      return [{ name, limits: config ? {} : { disabled: true }, otherKeys: [] }];
    }
    return [parseEntry(name, config as Record<string, Value>)];
  });
}

/** Tool names for a message, which only counts those that do not read like the name of a tool. */
export function quoteToolNames(names: readonly string[]): string {
  const shown = names.filter((name) => plainName(name) !== undefined);
  const hidden = names.length - shown.length;
  const quoted = shown.map((name) => `"${name}"`);
  if (hidden === 1) quoted.push('an entry which is not shown');
  if (hidden > 1) quoted.push(`${hidden} entries which are not shown`);
  return quoted.join(', ');
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

/** A transport which no target has, for {@link AgentMcpEntry.unknownTransport}. */
function findUnknownTransport(transport: Value | undefined): string | undefined {
  if (transport === undefined) return undefined;
  if (!isText(transport)) return '';
  return MCP_TRANSPORTS.includes(transport) ? undefined : (plainWord(transport) ?? '');
}

function parseEntry(name: string, config: Record<string, Value>): AgentMcpEntry {
  const properties = normalizeMcpServerConfig(config);
  const { transport, enabledTools, disabledTools } = properties;
  // Every tool is no limit
  if (Array.isArray(enabledTools) && enabledTools.includes('*')) delete properties['enabledTools'];
  const unknownTransport = findUnknownTransport(transport);

  if (config['command'] === undefined && config['url'] === undefined) {
    const limits: McpServerLimits = {};
    if (properties['disabled'] === true) limits.disabled = true;
    rememberOffKey(limits, config);
    const enabled = properties['enabledTools'];
    if (Array.isArray(enabled)) limits.enabledTools = enabled.filter(isText);
    if (Array.isArray(disabledTools)) limits.disabledTools = disabledTools.filter(isText);
    const otherKeys = Object.keys(config).filter((key) => !isKnownKey(LIMIT_KEYS, config, key));
    return { name, limits, otherKeys, unknownTransport };
  }

  const server =
    unknownTransport === undefined
      ? extractMcpServers({
          content: { type: 'ObjectContent', properties: { [name]: properties } },
        })[0]
      : undefined;
  const otherKeys = Object.keys(config).filter(
    (key) => !isKnownKey(INLINE_SERVER_KEYS, config, key)
  );
  const { timeout } = config;
  const nativeTimeout = typeof timeout === 'number' && timeout > 0 ? timeout : undefined;
  return { name, server, limits: {}, otherKeys, nativeTimeout, unknownTransport };
}

/** Whether a list of tool names has a pattern, such as `get_*`. */
export function hasToolPattern(tools: readonly string[] | undefined): boolean {
  return tools?.some((tool) => tool.includes('*')) ?? false;
}

/** The limits which are set. */
export function limitKeys(limits: McpServerLimits): (keyof McpServerLimits)[] {
  const keys: (keyof McpServerLimits)[] = [];
  if (limits.disabled) keys.push('disabled');
  if (limits.enabledTools && !limits.enabledTools.includes('*')) keys.push('enabledTools');
  if (limits.disabledTools?.length) keys.push('disabledTools');
  return keys;
}

/** Claude Code puts `_` for other characters in the names of MCP tools. */
export function toolNamePart(name: string): string {
  return name.replaceAll(/[^\w-]/g, '_');
}

/** Whether a tool name has the parts of a pattern with `*`, in their order. A name without one must be equal. */
export function matchesPattern(tool: string, pattern: string): boolean {
  if (!pattern.includes('*')) return tool === pattern;
  const parts = pattern.split('*');
  const first = parts.shift() ?? '';
  const last = parts.pop() ?? '';
  if (!tool.startsWith(first) || !tool.endsWith(last)) return false;
  let from = first.length;
  for (const part of parts) {
    const at = tool.indexOf(part, from);
    if (at < 0) return false;
    from = at + part.length;
  }
  return from <= tool.length - last.length;
}

/**
 * Whether the limits of a server leave an agent no tool of it: it is disabled,
 * or `disabledTools` covers every enabled tool.
 */
export function isServerOff({
  disabled,
  enabledTools,
  disabledTools = [],
}: McpServerLimits): boolean {
  if (disabled === true || disabledTools.includes('*')) return true;
  if (!enabledTools || enabledTools.includes('*')) return false;
  return enabledTools.every((tool) => disabledTools.some((off) => matchesPattern(tool, off)));
}

/** The keys with which the MCP file of a target turns off or limits a server. */
export interface McpFileKeys {
  /** The file turns a server off with `disabled: true`. */
  off?: true;
  enabledTools?: string;
  disabledTools?: string;
  /** The docs of the target do not confirm `disabledTools` for its file. */
  unconfirmed?: true;
}

const ALL_FILE_KEYS: McpFileKeys = {
  off: true,
  enabledTools: 'enabledTools',
  disabledTools: 'disabledTools',
};

/** A target which is not here has no such key, or none that we know of. */
export const MCP_FILE_KEYS: Readonly<Partial<Record<string, McpFileKeys>>> = {
  antigravity: ALL_FILE_KEYS,
  cline: { off: true },
  crush: { off: true, enabledTools: 'enabled_tools', disabledTools: 'disabled_tools' },
  factory: ALL_FILE_KEYS,
  gemini: { enabledTools: 'includeTools', disabledTools: 'excludeTools' },
  'qwen-code': { enabledTools: 'includeTools', disabledTools: 'excludeTools' },
  roo: { off: true, disabledTools: 'disabledTools' },
  // Documented for `.devin/mcp_config.json`, the successor with the same shape
  windsurf: { disabledTools: 'disabledTools', unconfirmed: true },
};

/**
 * The servers as the MCP file of a target can say them. A server which is off
 * is written as disabled, or left out when the file cannot say that. An empty
 * tool list is never written, because a tool can read it as all tools.
 */
function fitFileLimits(
  servers: readonly McpServerDefinition[],
  keys: McpFileKeys
): McpServerDefinition[] {
  return servers.flatMap((server) => {
    const unlimited = { ...server, enabledTools: undefined, disabledTools: undefined };
    if (isServerOff(server)) return keys.off ? [{ ...unlimited, disabled: true }] : [];
    const { enabledTools, disabledTools } = server;
    return [
      {
        ...unlimited,
        disabled: keys.off ? server.disabled : undefined,
        enabledTools: keys.enabledTools && !enabledTools?.includes('*') ? enabledTools : undefined,
        disabledTools: keys.disabledTools && disabledTools?.length ? disabledTools : undefined,
      },
    ];
  });
}

/** The MCP file of a target, with the keys and limits which the target reads. */
export function serializeMcpFile(
  target: string,
  servers: readonly McpServerDefinition[],
  { format = 'json', wrapperKey }: { format?: 'json' | 'toml'; wrapperKey?: string } = {}
): string {
  const keys = MCP_FILE_KEYS[target] ?? {};
  const fitted = fitFileLimits(servers, keys);
  if (format === 'toml') return serializeMcpServersToToml(fitted) || '# No MCP server is on.\n';
  return serializeMcpServersToJsonString(fitted, {
    envReference: MCP_ENV_REFERENCES[target],
    timeoutKeys: MCP_TIMEOUT_KEYS[target],
    toolKeys: keys,
    wrapperKey,
  });
}

/** A limit as the user wrote it, to name it in a message. */
export function writtenLimit(limits: McpServerLimits, key: keyof McpServerLimits): string {
  return key === 'disabled' && OFF_BY_ENABLED.has(limits) ? 'enabled: false' : key;
}

/** A top-level server with the limits of the entry which names it. */
export function narrowServer(
  server: McpServerDefinition,
  limits: McpServerLimits
): McpServerDefinition {
  const narrowed = { ...server };
  copyOffKey(server, narrowed);
  if (limits.disabled) {
    narrowed.disabled = true;
    copyOffKey(limits, narrowed);
  }
  if (limits.enabledTools) {
    const defined = server.enabledTools;
    narrowed.enabledTools =
      defined && !defined.includes('*')
        ? limits.enabledTools.filter((tool) => defined.includes(tool))
        : limits.enabledTools;
  }
  if (limits.disabledTools) {
    narrowed.disabledTools = [
      ...new Set([...(server.disabledTools ?? []), ...limits.disabledTools]),
    ];
  }
  return narrowed;
}

/**
 * The names such a file lists, and whether it leaves any entry out. A name
 * alone would give the agent the server without the limits of its entry.
 */
export function writableMcpNames(mcpServers: Value | undefined): {
  names: string[];
  leftOut: boolean;
} {
  const names = parseAgentMcpEntries(mcpServers)
    .filter(
      ({ server, limits, unknownTransport }) =>
        unknownTransport === undefined && limitKeys(server ?? limits).length === 0
    )
    .map((entry) => entry.name);
  return { names, leftOut: names.length < nameList(mcpServers).length };
}

/** Env of a server file, with each `fromEnv` in the reference form of the file. */
export function mcpEnv(
  server: McpServerDefinition,
  reference: ((variable: string) => string) | undefined
): Record<string, string> | undefined {
  const references = reference
    ? Object.entries(server.envFrom ?? {}).map(([key, variable]) => [key, reference(variable)])
    : [];
  if (!server.env && references.length === 0) return undefined;
  return { ...server.env, ...(Object.fromEntries(references) as Record<string, string>) };
}

const bracedReference = (variable: string): string => `\${${variable}}`;
const prefixedReference = (variable: string): string => `\${env:${variable}}`;

/**
 * How the MCP file of a target reads an environment variable. A target which
 * is not here has no documented form.
 */
export const MCP_ENV_REFERENCES: Readonly<Record<string, (variable: string) => string>> = {
  claude: bracedReference,
  cursor: prefixedReference,
  factory: bracedReference,
  gemini: bracedReference,
  github: prefixedReference,
  grok: bracedReference,
  'qwen-code': bracedReference,
};

type TimeoutKeys = (timeoutMs: number) => Record<string, number>;

const millisecondTimeout: TimeoutKeys = (timeoutMs) => ({ timeout: timeoutMs });
const wholeSeconds = (timeoutMs: number): number => Math.ceil(timeoutMs / 1000);

/**
 * The timeout key which the tool of a target documents for its MCP file. A
 * target which is not here keeps `timeoutMs`.
 */
export const MCP_TIMEOUT_KEYS: Readonly<Record<string, TimeoutKeys>> = {
  antigravity: (timeoutMs) => ({ timeoutSeconds: wholeSeconds(timeoutMs) }),
  claude: (timeoutMs): Record<string, number> =>
    timeoutMs < CLAUDE_MIN_TIMEOUT_MS ? {} : { timeout: timeoutMs },
  factory: millisecondTimeout,
  gemini: millisecondTimeout,
  'qwen-code': millisecondTimeout,
  // Roo takes 1 to 3600 seconds
  roo: (timeoutMs) => ({ timeout: Math.min(wholeSeconds(timeoutMs), 3600) }),
};

const ENV_REFERENCE = /^\$\{([A-Za-z_]\w*)\}$/;
const BEARER_REFERENCE = /^Bearer \$\{([A-Za-z_]\w*)\}$/;
const ANY_REFERENCE = /\$[A-Za-z_{]/;

function codexHeaderConfig(
  fixed: Record<string, string>,
  fromEnv: Record<string, string>,
  bearerVariable: string | undefined
): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  if (Object.keys(fixed).length > 0) config['http_headers'] = fixed;
  if (Object.keys(fromEnv).length > 0) config['env_http_headers'] = fromEnv;
  if (bearerVariable !== undefined) config['bearer_token_env_var'] = bearerVariable;
  return config;
}

/**
 * Header keys of a Codex server. Codex sends `http_headers` as written, so a
 * whole value or a bearer token which is one variable moves to the key which
 * names it. `textHeaders` are the headers whose reference stays as text.
 */
export function toCodexHeaders(headers: Record<string, string>): {
  config: Record<string, unknown>;
  textHeaders: string[];
  repeatedHeaders: string[];
} {
  const fixed: Record<string, string> = {};
  const fromEnv: Record<string, string> = {};
  const textHeaders: string[] = [];
  const isAuthorization = (name: string): boolean => name.toLowerCase() === 'authorization';
  // Header names ignore case, and Codex takes one bearer token
  const repeatedHeaders = Object.keys(headers).filter(isAuthorization).slice(1);
  let bearerVariable: string | undefined;

  for (const [name, value] of Object.entries(headers)) {
    if (repeatedHeaders.includes(name)) continue;
    const bearer = isAuthorization(name) ? BEARER_REFERENCE.exec(value) : null;
    const variable = ENV_REFERENCE.exec(value)?.[1];
    if (bearer) {
      bearerVariable = bearer[1];
      continue;
    }
    if (variable === undefined) {
      fixed[name] = value;
      if (ANY_REFERENCE.test(value) || isReferenceValue(value)) textHeaders.push(name);
    } else {
      fromEnv[name] = variable;
    }
  }

  const config = codexHeaderConfig(fixed, fromEnv, bearerVariable);
  return { config, textHeaders, repeatedHeaders };
}

/**
 * Get MCP server names as a string array (for agent-level mcpServers field).
 * Used by formatters that reference servers by name (e.g. Claude, Factory).
 */
export function getMcpServerNames(servers: McpServerDefinition[]): string[] {
  return servers.map((s) => s.name);
}

/**
 * Serialize MCP servers to standard JSON format (used by most tools).
 * Output: { "mcpServers": { "<name>": { ... } } }
 *
 * Stdio servers are emitted as an executable string plus an argument array,
 * which is the shape every JSON-based MCP host parses. A single `command`
 * array is not launchable.
 *
 * @param servers - MCP server definitions
 * @param options - Serialization options
 * @param options.omitDisabled - If true, skip disabled servers (default: false)
 * @param options.envKey - Key for environment variables ("env" default)
 * @param options.urlKey - Key for URL ("url" default, some tools use "serverUrl")
 * @param options.includeType - If true, include "type" field (default: true)
 * @param options.timeoutKeys - Keys for the timeout ("timeoutMs" default)
 */
export function serializeMcpServersToJson(
  servers: McpServerDefinition[],
  options?: {
    omitDisabled?: boolean;
    envKey?: string;
    urlKey?: string;
    headersKey?: string;
    includeType?: boolean;
    envReference?: (variable: string) => string;
    timeoutKeys?: TimeoutKeys;
    toolKeys?: McpFileKeys;
  }
): Record<string, Record<string, unknown>> {
  const result: Record<string, Record<string, unknown>> = {};
  const includeType = options?.includeType ?? true;
  const envKey = options?.envKey ?? 'env';
  const urlKey = options?.urlKey ?? 'url';
  const headersKey = options?.headersKey ?? 'headers';

  for (const server of servers) {
    if (options?.omitDisabled && server.disabled) continue;

    const entry: Record<string, unknown> = {};

    if (includeType) {
      entry['type'] = server.transport;
    }

    if (server.transport === 'stdio') {
      if (server.command && server.command.length > 0) {
        entry['command'] = server.command[0];
        const args = server.command.slice(1);
        if (args.length > 0) entry['args'] = args;
      }
    } else {
      if (server.url) entry[urlKey] = server.url;
      if (server.headers) entry[headersKey] = server.headers;
    }

    const env = mcpEnv(server, options?.envReference);
    if (env) entry[envKey] = env;
    if (server.disabled !== undefined) entry['disabled'] = server.disabled;
    const enabledKey = options?.toolKeys?.enabledTools ?? 'enabledTools';
    const disabledKey = options?.toolKeys?.disabledTools ?? 'disabledTools';
    if (server.enabledTools) entry[enabledKey] = server.enabledTools;
    if (server.disabledTools) entry[disabledKey] = server.disabledTools;
    if (server.timeoutMs) {
      const timeoutKeys = options?.timeoutKeys;
      Object.assign(entry, timeoutKeys?.(server.timeoutMs) ?? { timeoutMs: server.timeoutMs });
    }

    result[server.name] = entry;
  }

  return result;
}

/**
 * Serialize MCP servers to JSON string (full config file format).
 * Output: '{"mcpServers": {...}}'
 */
export function serializeMcpServersToJsonString(
  servers: McpServerDefinition[],
  options?: {
    omitDisabled?: boolean;
    envKey?: string;
    urlKey?: string;
    headersKey?: string;
    includeType?: boolean;
    wrapperKey?: string;
    envReference?: (variable: string) => string;
    timeoutKeys?: TimeoutKeys;
    toolKeys?: McpFileKeys;
  }
): string {
  const wrapperKey = options?.wrapperKey ?? 'mcpServers';
  const json = serializeMcpServersToJson(servers, options);
  return JSON.stringify({ [wrapperKey]: json }, null, 2) + '\n';
}

function pushTomlCommand(lines: string[], command: readonly string[]): void {
  const [executable, ...args] = command;
  if (executable !== undefined) lines.push(`command = "${escapeTomlString(executable)}"`);
  if (args.length === 0) return;
  const quoted = args.map((arg) => '"' + escapeTomlString(arg) + '"');
  lines.push(`args = [${quoted.join(', ')}]`);
}

/**
 * Serialize MCP servers to TOML format (used by Codex, OpenHands, Crush).
 * Output: [mcp_servers.<name>] tables
 */
export function serializeMcpServersToToml(
  servers: McpServerDefinition[],
  options?: { omitDisabled?: boolean; tablePrefix?: string }
): string {
  const tablePrefix = options?.tablePrefix ?? 'mcp_servers';
  const lines: string[] = [];

  for (const server of servers) {
    if (options?.omitDisabled && server.disabled) continue;

    lines.push(`[${tablePrefix}.${tomlKey(server.name)}]`);

    if (server.transport === 'stdio') {
      pushTomlCommand(lines, server.command ?? []);
    } else {
      if (server.url) lines.push(`url = "${escapeTomlString(server.url)}"`);
      if (server.transport) lines.push(`type = "${server.transport}"`);
    }
    // Keys after a sub table belong to that table
    if (server.disabled !== undefined) lines.push(`disabled = ${server.disabled}`);
    if (server.timeoutMs) lines.push(`timeout_ms = ${server.timeoutMs}`);

    if (server.env) {
      lines.push(`[mcp_servers.${tomlKey(server.name)}.env]`);
      for (const [k, v] of Object.entries(server.env)) {
        lines.push(`${tomlKey(k)} = "${escapeTomlString(v)}"`);
      }
    }

    if (server.headers) {
      lines.push(`[mcp_servers.${tomlKey(server.name)}.headers]`);
      for (const [k, v] of Object.entries(server.headers)) {
        lines.push(`${tomlKey(k)} = "${escapeTomlString(v)}"`);
      }
    }

    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Serialize MCP server names to a YAML array string (for frontmatter).
 * Output: ["server1", "server2"]
 */
export function serializeMcpServerNamesToYaml(servers: McpServerDefinition[]): string {
  const names = getMcpServerNames(servers);
  if (names.length === 0) return '[]';
  return `[${names.map(yamlDoubleQuotedScalar).join(', ')}]`;
}

function serializeYamlScalar(value: string): string {
  // Bare text such as `8080` or `true` is not a string for a YAML reader
  return /^[a-zA-Z0-9_./-]+$/.test(value)
    ? yamlScalarKeptIfExact(value, value)
    : yamlDoubleQuotedScalar(value);
}

function pushYamlCommand(
  lines: string[],
  indent: string,
  type: string,
  command: string[] | undefined
): void {
  const [executable, ...args] = command ?? [];
  if (executable === undefined) return;
  lines.push(`${indent}type: ${type}`, `${indent}command: ${serializeYamlScalar(executable)}`);
  if (args.length === 0) return;
  lines.push(`${indent}args:`, ...args.map((arg) => `${indent}  - ${serializeYamlScalar(arg)}`));
}

function pushYamlMap(
  lines: string[],
  indent: string,
  key: string,
  values: Record<string, string> | undefined
): void {
  const entries = Object.entries(values ?? {});
  if (entries.length === 0) return;
  lines.push(
    `${indent}${key}:`,
    ...entries.map(([k, v]) => `${indent}  ${serializeYamlScalar(k)}: ${serializeYamlScalar(v)}`)
  );
}

/**
 * Serialize MCP servers inline for YAML frontmatter (used by GitHub Copilot).
 * Output: mcp-servers:\n  <name>:\n    type: ...\n    command: ...
 */
export function serializeMcpServersToYamlInline(
  servers: McpServerDefinition[],
  indent = '  ',
  stdioType = 'local'
): string {
  const lines: string[] = [];

  for (const server of servers) {
    lines.push(`${indent}${serializeYamlScalar(server.name)}:`);

    if (server.transport === 'stdio') {
      pushYamlCommand(lines, `${indent}  `, stdioType, server.command);
    } else {
      lines.push(`${indent}  type: ${serializeYamlScalar(server.transport)}`);
      if (server.url) lines.push(`${indent}  url: ${serializeYamlScalar(server.url)}`);
      pushYamlMap(lines, `${indent}  `, 'headers', server.headers);
    }

    pushYamlMap(lines, `${indent}  `, 'env', mcpEnv(server, bracedReference));
    if (server.enabledTools) {
      const tools = server.enabledTools.map(serializeYamlScalar).join(', ');
      lines.push(`${indent}  tools: [${tools}]`);
    }
  }

  return lines.join('\n');
}

/**
 * Generate a FormatterOutput for an MCP config JSON file.
 */
export function generateMcpJsonFile(
  servers: McpServerDefinition[],
  path: string,
  options?: {
    omitDisabled?: boolean;
    envKey?: string;
    urlKey?: string;
    headersKey?: string;
    includeType?: boolean;
    wrapperKey?: string;
    envReference?: (variable: string) => string;
    timeoutKeys?: TimeoutKeys;
  }
): { path: string; content: string } {
  return {
    path,
    content: serializeMcpServersToJsonString(servers, options),
  };
}

/**
 * Generate a FormatterOutput for an MCP config TOML file.
 */
export function generateMcpTomlFile(
  servers: McpServerDefinition[],
  path: string,
  options?: { omitDisabled?: boolean; tablePrefix?: string }
): { path: string; content: string } {
  return {
    path,
    content: serializeMcpServersToToml(servers, options),
  };
}
