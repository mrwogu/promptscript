import { plainValue, type Block, type Program, type Value } from '@promptscript/core';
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
  /** URL for http/sse transport. */
  url?: string;
  /** HTTP headers for http/sse transport. */
  headers?: Record<string, string>;
  /** Environment variables for stdio transport. */
  env?: Record<string, string>;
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
 * Find the @mcpServers block in an AST.
 */
export function findMcpServersBlock(ast: Program): Block | undefined {
  return ast.blocks.find((b) => b.name === 'mcpServers');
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
    const obj = value as Record<string, Value>;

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

    if (Array.isArray(command)) {
      server.command = command.filter((c): c is string => typeof c === 'string');
    }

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

    const env = obj['env'];
    if (env && typeof env === 'object' && !Array.isArray(env)) {
      server.env = {};
      for (const [k, v] of Object.entries(env as Record<string, Value>)) {
        if (typeof v === 'string') server.env[k] = v;
      }
    }

    const disabled = obj['disabled'];
    if (typeof disabled === 'boolean') server.disabled = disabled;

    const enabledTools = obj['enabledTools'];
    if (Array.isArray(enabledTools)) {
      server.enabledTools = enabledTools.filter((t): t is string => typeof t === 'string');
    }

    const disabledTools = obj['disabledTools'];
    if (Array.isArray(disabledTools)) {
      server.disabledTools = disabledTools.filter((t): t is string => typeof t === 'string');
    }

    const timeoutMs = obj['timeoutMs'];
    if (typeof timeoutMs === 'number') server.timeoutMs = timeoutMs;

    servers.push(server);
  }

  return servers;
}

/** One server of the `mcpServers` field of an agent. */
export interface AgentMcpEntry {
  name: string;
  /** The config the entry has itself. Without it the entry names a server. */
  server?: McpServerDefinition;
  /** Keys of the entry which `server` does not hold. */
  otherKeys: string[];
}

/** Keys of an inline server config, under PromptScript and native names. */
const INLINE_SERVER_KEYS = new Set([
  'transport',
  'type',
  'command',
  'args',
  'url',
  'headers',
  'env',
  'disabled',
  'enabledTools',
  'tools',
  'disabledTools',
  'timeoutMs',
]);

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
    return nameList(mcpServers).map((name) => ({ name, otherKeys: [] }));
  }
  const entries = plainValue(mcpServers) as Record<string, unknown>;
  return Object.entries(entries).flatMap(([name, config]): AgentMcpEntry[] => {
    if (config === true) return [{ name, otherKeys: [] }];
    if (typeof config !== 'object' || config === null || Array.isArray(config)) return [];
    const server = parseInlineServer(name, config as Record<string, Value>);
    const otherKeys = Object.keys(config).filter((key) => !server || !INLINE_SERVER_KEYS.has(key));
    return [{ name, server, otherKeys }];
  });
}

/** The server of an entry with a `command` or a `url`. */
function parseInlineServer(
  name: string,
  config: Record<string, Value>
): McpServerDefinition | undefined {
  const { command, args, url, type, tools } = config;
  if (command === undefined && url === undefined) return undefined;

  const transport = config['transport'] ?? (type === 'local' ? 'stdio' : type);
  const enabledTools = config['enabledTools'] ?? tools;
  const properties: Record<string, Value> = { ...config };
  if (transport !== undefined) properties['transport'] = transport;
  if (command !== undefined) properties['command'] = [command, args ?? []].flat() as Value;
  if (enabledTools !== undefined) properties['enabledTools'] = enabledTools;
  return extractMcpServers({
    content: { type: 'ObjectContent', properties: { [name]: properties } },
  })[0];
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
 */
export function serializeMcpServersToJson(
  servers: McpServerDefinition[],
  options?: {
    omitDisabled?: boolean;
    envKey?: string;
    urlKey?: string;
    headersKey?: string;
    includeType?: boolean;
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

    if (server.env) entry[envKey] = server.env;
    if (server.disabled !== undefined) entry['disabled'] = server.disabled;
    if (server.enabledTools) entry['enabledTools'] = server.enabledTools;
    if (server.disabledTools) entry['disabledTools'] = server.disabledTools;
    if (server.timeoutMs) entry['timeoutMs'] = server.timeoutMs;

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
  }
): string {
  const wrapperKey = options?.wrapperKey ?? 'mcpServers';
  const json = serializeMcpServersToJson(servers, options);
  return JSON.stringify({ [wrapperKey]: json }, null, 2) + '\n';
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
      if (server.command && server.command.length > 0) {
        lines.push(
          `command = [${server.command.map((c) => `"${escapeTomlString(c)}"`).join(', ')}]`
        );
      }
    } else {
      if (server.url) lines.push(`url = "${escapeTomlString(server.url)}"`);
      if (server.transport) lines.push(`type = "${server.transport}"`);
    }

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

    if (server.disabled !== undefined) lines.push(`disabled = ${server.disabled}`);
    if (server.timeoutMs) lines.push(`timeout_ms = ${server.timeoutMs}`);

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
      lines.push(`${indent}  type: ${server.transport}`);
      if (server.url) lines.push(`${indent}  url: ${serializeYamlScalar(server.url)}`);
      pushYamlMap(lines, `${indent}  `, 'headers', server.headers);
    }

    pushYamlMap(lines, `${indent}  `, 'env', server.env);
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
