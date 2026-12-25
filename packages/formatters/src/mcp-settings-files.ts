import type { Block, StructuredMergePlan } from '@promptscript/core';
import {
  extractMcpServers,
  fitFileLimits,
  mcpEnv,
  MCP_ENV_REFERENCES,
  MCP_FILE_KEYS,
  type McpServerDefinition,
} from './mcp-helpers.js';

type Entry = Record<string, unknown>;

interface SettingsFile {
  /** Key of the file which holds the servers. */
  key: string;
  /** One server in the words of the tool, or undefined when it cannot run it. */
  entry: (
    server: McpServerDefinition,
    env: Record<string, string> | undefined
  ) => Entry | undefined;
}

function compact(entry: Entry): Entry {
  return Object.fromEntries(Object.entries(entry).filter(([, value]) => value !== undefined));
}

function isStdio(server: McpServerDefinition): boolean {
  return server.transport === 'stdio';
}

function commandParts(server: McpServerDefinition, env: Record<string, string> | undefined): Entry {
  const [command, ...args] = server.command ?? [];
  return { command, args: args.length > 0 ? args : undefined, env };
}

function remoteParts(server: McpServerDefinition): Entry {
  return { url: server.url, headers: server.headers };
}

/** Gemini CLI and Qwen Code list tools with the same keys. */
function toolLists(server: McpServerDefinition): Entry {
  return {
    includeTools: server.enabledTools,
    excludeTools: server.disabledTools,
    timeout: server.timeoutMs,
  };
}

function seconds(milliseconds: number | undefined): number | undefined {
  return milliseconds === undefined ? undefined : Math.ceil(milliseconds / 1000);
}

/** The files of a tool which hold its MCP servers next to other settings. */
const SETTINGS_FILES: Readonly<Partial<Record<string, SettingsFile>>> = {
  gemini: {
    key: 'mcpServers',
    entry: (server, env) => ({
      ...(isStdio(server)
        ? commandParts(server, env)
        : { ...remoteParts(server), type: server.transport }),
      ...toolLists(server),
    }),
  },
  'qwen-code': {
    key: 'mcpServers',
    entry: (server, env) => {
      if (isStdio(server)) return { ...commandParts(server, env), ...toolLists(server) };
      // Qwen Code reads `url` as SSE and `httpUrl` as streamable HTTP
      const urlKey = server.transport === 'sse' ? 'url' : 'httpUrl';
      return { [urlKey]: server.url, headers: server.headers, ...toolLists(server) };
    },
  },
  crush: {
    key: 'mcp',
    entry: (server, env) => ({
      type: server.transport,
      ...(isStdio(server) ? commandParts(server, env) : remoteParts(server)),
      disabled: server.disabled || undefined,
      enabled_tools: server.enabledTools,
      disabled_tools: server.disabledTools,
      timeout: seconds(server.timeoutMs),
    }),
  },
  zed: {
    key: 'context_servers',
    entry: (server, env) => {
      // Zed connects over stdio and streamable HTTP only
      if (server.transport === 'sse') return undefined;
      return {
        ...(isStdio(server) ? commandParts(server, env) : remoteParts(server)),
        enabled: server.disabled ? false : undefined,
        timeout: seconds(server.timeoutMs),
      };
    },
  },
  kilo: {
    key: 'mcp',
    entry: (server, env) => ({
      ...(isStdio(server)
        ? { type: 'local', command: server.command, environment: env }
        : { type: 'remote', ...remoteParts(server) }),
      enabled: server.disabled ? false : undefined,
      timeout: server.timeoutMs,
    }),
  },
};

/** Whether the MCP file of a target holds other settings of the user. */
export function isMcpSettingsTarget(target: string): boolean {
  return SETTINGS_FILES[target] !== undefined;
}

/**
 * The servers as a settings file of a target says them, with the plan to merge
 * them into the file of the user. Each server which the block declares and this
 * output does not write is removed there, so a server turned off does not stay.
 */
export function serializeMcpSettingsFile(
  target: string,
  block: Block
): { content: string; merge: StructuredMergePlan } | undefined {
  const file = SETTINGS_FILES[target];
  if (!file || block.content.type !== 'ObjectContent') return undefined;
  const declared = Object.keys(block.content.properties);
  if (declared.length === 0) return undefined;

  const reference = MCP_ENV_REFERENCES[target];
  const servers = fitFileLimits(
    extractMcpServers({ content: block.content }),
    MCP_FILE_KEYS[target] ?? {}
  );
  const written = new Map<string, Entry>();
  for (const server of servers) {
    const entry = file.entry(server, mcpEnv(server, reference));
    if (entry) written.set(server.name, compact(entry));
  }

  const content = JSON.stringify({ [file.key]: Object.fromEntries(written) }, null, 2) + '\n';
  const value = Object.fromEntries(declared.map((name) => [name, written.get(name) ?? null]));
  return {
    content,
    merge: { format: 'json', owner: target, operations: [{ path: file.key, value }] },
  };
}
