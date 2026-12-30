import type { ModelsConfig, Program, Value } from '@promptscript/core';
import {
  isTextContent,
  mergeToolLists,
  normalizeMcpServerConfig,
  plainValue,
} from '@promptscript/core';
import {
  MarkdownInstructionFormatter,
  type MarkdownAgentConfig,
} from '../markdown-instruction-formatter.js';
import type {
  FormatOptions,
  FormatterOutput,
  FormatterVersionMap,
  FormatterWarning,
} from '../types.js';
import {
  extractHooks,
  generateCodexHookConfig,
  getHookCompatibilityWarnings,
} from '../hook-adapters.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import { nameList, textField } from '../text-field.js';
import {
  appendAgentCapabilityWarnings,
  getAgentMcpCapabilityWarnings,
  getMcpFileCapabilityWarnings,
  type AgentMcpServers,
} from '../agent-capability-warnings.js';
import { toTargetModel } from '../model-mapping.js';
import {
  findMcpServersBlock,
  extractMcpServers,
  serializeMcpServersToJsonString,
  isServerOff,
  type McpServerDefinition,
  parseAgentMcpEntries,
  envText,
  isInlineServerMap,
  toCodexHeaders,
  hasToolPattern,
  limitKeys,
  narrowServer,
} from '../mcp-helpers.js';
import { findPluginsBlock, extractPlugins, serializePluginsToJson } from '../plugin-helpers.js';
import { escapeTomlString, tomlKey, tomlMultilineString } from '../toml.js';

/** The limit of the AGENTS.md v1.1 proposal. */
const MAX_FRONTMATTER_DESCRIPTION = 200;

/**
 * Supported Codex output format versions.
 */
export type CodexVersion = 'simple' | 'multifile' | 'full';

/**
 * Codex formatter version information.
 */
export const CODEX_VERSIONS: Readonly<
  Record<string, { name: string; description: string; outputPath: string }>
> = {
  simple: {
    name: 'simple',
    description: 'Single AGENTS.md file',
    outputPath: 'AGENTS.md',
  },
  multifile: {
    name: 'multifile',
    description: 'AGENTS.md + .codex/agents/<name>.toml + .agents/skills/<name>/SKILL.md',
    outputPath: 'AGENTS.md',
  },
  full: {
    name: 'full',
    description: 'Multifile + skills (Codex full mode)',
    outputPath: 'AGENTS.md',
  },
} as const;

/**
 * Serialize a value to TOML format.
 * Supports: strings, numbers, booleans, arrays, and multiline strings.
 */
function serializeTomlValue(value: unknown, indent = ''): string {
  if (value === null || value === undefined) {
    return '""';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (typeof value === 'string') {
    // Use multiline string for content with newlines
    if (value.includes('\n')) {
      return tomlMultilineString(value);
    }
    return `"${escapeTomlString(value)}"`;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    const items = value.map((v) => serializeTomlValue(v, indent));
    return `[${items.join(', ')}]`;
  }
  if (typeof value === 'object') {
    // Serialize as inline table
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) return '{}';
    const pairs = entries.map(([k, v]) => `${tomlKey(k)} = ${serializeTomlValue(v, indent)}`);
    return `{ ${pairs.join(', ')} }`;
  }
  return '""';
}

/** Codex names of the server keys it spells differently. */
const CODEX_MCP_KEYS: Readonly<Record<string, string>> = {
  headers: 'http_headers',
  enabledTools: 'enabled_tools',
  disabledTools: 'disabled_tools',
};

const CODEX_TOOL_LISTS: ReadonlySet<string> = new Set(['enabled_tools', 'disabled_tools']);

/**
 * TOML config entries for one MCP server, a definition or an inline config.
 * Keys of Codex itself stay as written.
 */
function codexMcpServerConfig(config: object): Record<string, unknown> {
  const { command, args, url, headers, env, envFrom, disabled, timeoutMs, tools, ...rest } =
    mergeToolLists(config as Record<string, Value>);
  const { transport } = normalizeMcpServerConfig(config as Record<string, Value>);
  const declaredRemote = transport === 'http' || transport === 'sse';
  // Codex refuses command keys with a url, and header keys with a command
  const remote = url !== undefined && (command === undefined || declaredRemote);
  // `cwd` is a command key, which only a stdio server has
  if (remote && declaredRemote) delete rest['cwd'];
  const result: Record<string, unknown> = {
    ...(remote
      ? { url, ...toCodexHeaders(textValues(headers)).config }
      : { ...codexCommand(command, args), ...codexEnv(env, envFrom) }),
    ...codexOtherKeys(rest),
    ...codexTools(tools),
  };
  // Codex is not known to match patterns, so a pattern disables the server
  const patterns = hasToolPattern(textNames(rest['disabledTools']));
  if (disabled === true || patterns) result['enabled'] = false;
  if (typeof timeoutMs === 'number' && timeoutMs > 0) {
    // A key of Codex itself wins, for example one of an agent over the server
    result['startup_timeout_sec'] ??= timeoutMs / 1000;
    result['tool_timeout_sec'] ??= timeoutMs / 1000;
  }
  return result;
}

/** The keys which need no other value, under the names of Codex. */
function codexOtherKeys(config: Record<string, Value>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    // Codex infers the transport
    if (['name', 'transport', 'type'].includes(key)) continue;
    // A `null` tool list is one which is not written
    if (value === null && CODEX_TOOL_LISTS.has(CODEX_MCP_KEYS[key] ?? key)) continue;
    const list = key === 'enabledTools' && Array.isArray(value) && value.includes('*');
    if (!list) result[CODEX_MCP_KEYS[key] ?? key] = value;
  }
  return result;
}

/** A list is the allowlist of GitHub; Codex keeps a table under `tools`. */
function codexTools(tools: unknown): Record<string, unknown> {
  if (Array.isArray(tools)) return tools.includes('*') ? {} : { enabled_tools: tools };
  return tools === undefined || tools === null ? {} : { tools };
}

/** A command list is the executable and the arguments before `args`. */
function codexCommand(command: unknown, args: unknown): Record<string, unknown> {
  const list = Array.isArray(command) ? [...command, ...[args ?? []].flat()] : undefined;
  const [executable, ...tail] = list ?? [command];
  const rest = list ? tail : args;
  const hasArgs = Array.isArray(rest) ? rest.length > 0 : rest !== undefined;
  return {
    ...(executable === undefined ? {} : { command: executable }),
    ...(hasArgs ? { args: rest } : {}),
  };
}

function textNames(list: unknown): string[] {
  return Array.isArray(list) ? list.filter((name) => typeof name === 'string') : [];
}

function textValues(record: unknown): Record<string, string> {
  return Object.fromEntries(
    Object.entries(record ?? {}).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string'
    )
  );
}

/**
 * `env` holds fixed values. Codex forwards a variable only under its own name,
 * through `env_vars`.
 */
function codexEnv(env: unknown, envFrom: unknown): Record<string, unknown> {
  const fixed: Record<string, unknown> = {};
  const variables: Record<string, unknown> = { ...(envFrom as Record<string, unknown>) };
  for (const [key, value] of Object.entries(env ?? {})) {
    // `KEY: "${KEY}"` asks for the variable of the same name, which Codex can forward
    const variable =
      value === `\${${key}}` ? key : (value as { fromEnv?: unknown } | null)?.fromEnv;
    const text = envText(value);
    if (variable !== undefined) variables[key] = variable;
    else if (text !== undefined) fixed[key] = text;
  }
  const forwarded = Object.keys(variables).filter((key) => variables[key] === key);
  return {
    ...(Object.keys(fixed).length > 0 ? { env: fixed } : {}),
    ...(forwarded.length > 0 ? { env_vars: forwarded } : {}),
  };
}

/**
 * developer_instructions lines from the portable content field.
 */
function agentInstructionsLines(content: Value | undefined): string[] {
  // A text block keeps its own white space.
  const text = isTextContent(content) ? content.value : textField(content);
  return text === undefined ? [] : [`developer_instructions = ${serializeTomlValue(text)}`];
}

/** TOML table header for one MCP server name. */
function mcpServerTomlTableHeader(serverName: string): string {
  return `[mcp_servers.${tomlKey(serverName)}]`;
}

/**
 * TOML table lines for one MCP server config.
 */
function mcpServerTableLines(serverName: string, config: Record<string, unknown>): string[] {
  return [
    mcpServerTomlTableHeader(serverName),
    ...Object.entries(config).map(([key, val]) => `${tomlKey(key)} = ${serializeTomlValue(val)}`),
  ];
}

/** A server which offers no tool is off, and Codex has a key for that. */
function withOffState(server: McpServerDefinition): McpServerDefinition {
  return isServerOff(server) ? { ...server, disabled: true } : server;
}

/**
 * The `[agents]` table. Every Codex release reads `max_threads`: since 0.145 it is an
 * alias of `max_concurrent_threads_per_session`, which older ones do not know.
 */
function agentsTableToml(settings: FormatOptions['targetConfig']): string | undefined {
  const keys: string[] = [];
  if (typeof settings?.maxThreads === 'number' && settings.maxThreads >= 1) {
    keys.push(`max_threads = ${Math.floor(settings.maxThreads)}`);
  }
  if (typeof settings?.maxDepth === 'number' && settings.maxDepth >= 1) {
    keys.push(`max_depth = ${Math.floor(settings.maxDepth)}`);
  }
  return keys.length > 0 ? ['[agents]', ...keys].join('\n') : undefined;
}

/** The files which earlier releases wrote, where Codex does not read them. */
function retiredFiles(
  settings: FormatOptions['targetConfig'],
  servers: McpServerDefinition[]
): NonNullable<FormatterOutput['retiredOutputFiles']> {
  const files: NonNullable<FormatterOutput['retiredOutputFiles']> = [];
  if (servers.length > 0) {
    files.push({ path: '.codex/mcp.json', content: serializeMcpServersToJsonString(servers) });
  }
  if (settings?.agentsFile) {
    const content = `agents_file = "${escapeTomlString(settings.agentsFile)}"\n`;
    files.push({ path: '.codex/config.toml', content });
  }
  return files;
}

function agentsFileWarnings(settings: FormatOptions['targetConfig']): FormatterWarning[] {
  if (!settings?.agentsFile) return [];
  return [
    {
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: 'Codex has no setting for "agentsFile", so it is not written.',
      suggestion: 'Remove "agentsFile". Set "output" of the codex target to write another file.',
    },
  ];
}

/** Project settings of Codex and the tables of the MCP servers. */
function projectConfigToml(
  settings: FormatOptions['targetConfig'],
  servers: readonly McpServerDefinition[]
): { content: string; skipped: string[]; written: McpServerDefinition[] } {
  const agents = agentsTableToml(settings);
  const sections = agents ? [agents] : [];
  const skipped: string[] = [];
  const written: McpServerDefinition[] = [];
  for (const server of servers) {
    // Codex connects to stdio and streamable HTTP servers only
    if (server.transport === 'sse') continue;
    const config = codexMcpServerConfig(withOffState(server));
    // Codex does not start with a table which names no transport
    if (config['command'] === undefined && config['url'] === undefined) skipped.push(server.name);
    else {
      sections.push(mcpServerTableLines(server.name, config).join('\n'));
      written.push(server);
    }
  }
  const content = sections.length > 0 ? `${sections.join('\n\n')}\n` : '';
  return { content, skipped, written };
}

/** The server of each entry of the mcpServers field, its own or a top-level one. */
function agentMcpServers(
  mcpServers: Value | undefined,
  definedMcpServers: readonly McpServerDefinition[]
): McpServerDefinition[] {
  return parseAgentMcpEntries(mcpServers).flatMap(({ name, server, limits }) => {
    if (server) return [server];
    const defined = definedMcpServers.find((s) => s.name === name);
    if (!defined) return [];
    const own = plainValue(mcpServers!) as Record<string, Value>;
    return [withOverrides(narrowServer(defined, limits), own[name])];
  });
}

/** A server with the `env` and `headers` of a named entry, which win per key. */
function withOverrides(server: McpServerDefinition, entry: Value | undefined): McpServerDefinition {
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return server;
  const { env, headers } = entry as Record<string, Value>;
  const [own] = extractMcpServers({
    content: {
      type: 'ObjectContent',
      properties: { own: { transport: 'stdio', env: env ?? null, headers: headers ?? null } },
    },
  });
  const { env: fixed = {}, envFrom = {}, headers: added = {} } = own!;
  const changed = new Set([...Object.keys(fixed), ...Object.keys(envFrom)]);
  // Header names ignore case
  const replaced = new Set(Object.keys(added).map((name) => name.toLowerCase()));
  const merged: McpServerDefinition = { ...server };
  if (changed.size > 0) {
    merged.env = { ...without(server.env, (key) => changed.has(key)), ...fixed };
    merged.envFrom = { ...without(server.envFrom, (key) => changed.has(key)), ...envFrom };
  }
  if (replaced.size > 0) {
    const kept = without(server.headers, (name) => replaced.has(name.toLowerCase()));
    merged.headers = { ...kept, ...added };
  }
  return merged;
}

function without(
  record: Record<string, string> | undefined,
  isReplaced: (key: string) => boolean
): Record<string, string> {
  return Object.fromEntries(Object.entries(record ?? {}).filter(([key]) => !isReplaced(key)));
}

/**
 * mcp_servers section lines from the mcpServers field.
 *
 * Accepts an inline object of server configs or the canonical array of
 * server names; names resolve against the top-level @mcpServers block, and
 * names without a definition are omitted. An inline entry without a command or
 * url adds its keys to that server.
 */
function agentMcpServerLines(
  mcpServers: Value | undefined,
  definedMcpServers: readonly McpServerDefinition[] = []
): string[] {
  const find = (name: string): McpServerDefinition | undefined =>
    definedMcpServers.find((server) => server.name === name);
  // Codex cannot connect to sse, which the warnings report
  const table = (name: string, config: object, transport: unknown): string[] =>
    transport === 'sse' ? [] : mcpServerTableLines(name, codexMcpServerConfig(config));

  if (!isInlineServerMap(mcpServers)) {
    return nameList(mcpServers).flatMap((name) => {
      const defined = find(name);
      return defined ? table(name, defined, defined.transport) : [];
    });
  }
  const authored = plainValue(mcpServers) as Record<string, unknown>;
  return parseAgentMcpEntries(mcpServers).flatMap(
    ({ name, server, limits, otherKeys, unknownTransport }) => {
      if (unknownTransport !== undefined) return [];
      const value = authored[name];
      const own = typeof value === 'object' && value !== null ? value : undefined;
      if (server) return table(name, value as object, server.transport);
      const defined = find(name);
      if (!defined) {
        const { transport, type } = (own ?? {}) as { transport?: unknown; type?: unknown };
        return own && limitKeys(limits).length === 0 ? table(name, own, transport ?? type) : [];
      }
      const extra = Object.fromEntries(
        otherKeys
          .filter((key) => key !== 'env' && key !== 'headers')
          .map((key) => [key, (own as Record<string, unknown>)[key]])
      );
      const merged = withOverrides(narrowServer(defined, limits), own as Value);
      return table(name, { ...merged, ...extra }, defined.transport);
    }
  );
}

/**
 * Serialize an agent configuration to Codex TOML format.
 *
 * Maps portable PRS fields to Codex agent TOML fields:
 * - content -> developer_instructions
 * - reasoningEffort -> model_reasoning_effort
 * - sandboxMode -> sandbox_mode
 * - nicknameCandidates -> nickname_candidates
 * - mcpServers -> mcp_servers
 * - skills -> skills.config
 */
function serializeAgentToml(
  agentName: string,
  agent: Record<string, Value>,
  definedMcpServers?: readonly McpServerDefinition[],
  models?: ModelsConfig
): string {
  const lines: string[] = [];

  // Required fields
  lines.push(`name = "${escapeTomlString(agentName)}"`);

  const description = textField(agent['description']);
  if (description !== undefined) {
    lines.push(`description = "${escapeTomlString(description)}"`);
  }

  // developer_instructions from content (per architecture decision: content is sole source)
  lines.push(...agentInstructionsLines(agent['content']));

  // model from agent config (optional), mapped to an OpenAI model id
  const model = textField(agent['model']);
  const codexModel = model === undefined ? undefined : toTargetModel(model, 'codex', models);
  if (codexModel) {
    lines.push(`model = "${escapeTomlString(codexModel)}"`);
  }

  // model_reasoning_effort from reasoningEffort
  const reasoningEffort = textField(agent['reasoningEffort']);
  if (reasoningEffort !== undefined) {
    lines.push(`model_reasoning_effort = "${escapeTomlString(reasoningEffort)}"`);
  }

  // sandbox_mode from sandboxMode
  const sandboxMode = textField(agent['sandboxMode']);
  if (sandboxMode !== undefined) {
    lines.push(`sandbox_mode = "${escapeTomlString(sandboxMode)}"`);
  }

  // nickname_candidates from nicknameCandidates
  const nicknameCandidates = agent['nicknameCandidates'];
  if (Array.isArray(nicknameCandidates)) {
    const escaped = nicknameCandidates
      .map(textField)
      .filter((c) => c !== undefined)
      .map((c) => `"${escapeTomlString(c)}"`);
    lines.push(`nickname_candidates = [${escaped.join(', ')}]`);
  }

  // mcp_servers from mcpServers: inline configs or names resolved against
  // the top-level @mcpServers block.
  const serverTables = agentMcpServerLines(agent['mcpServers'], definedMcpServers);
  if (serverTables.length > 0) {
    lines.push('', '[mcp_servers]', ...serverTables);
  }

  // skills.config from skills
  // A list is written even when it is empty, another value only when it names skills.
  const skills = agent['skills'];
  if (Array.isArray(skills) || textField(skills)) {
    const skillNames = nameList(skills).map((s) => `"${escapeTomlString(s)}"`);
    lines.push('', '[skills]', `config = [${skillNames.join(', ')}]`);
  }

  return lines.join('\n') + '\n';
}

/**
 * Validate agent name is safe for file path usage.
 * Rejects path traversal, empty names, and shell-unsafe characters.
 */
function isValidAgentName(name: string): boolean {
  if (!name || name.length === 0) return false;
  if (name.includes('/') || name.includes('\\') || name.includes('..')) return false;
  if (name.includes('\0') || name.includes('\n') || name.includes('\r')) return false;
  // Only allow alphanumeric, hyphens, underscores, dots
  return /^[a-zA-Z0-9._-]+$/.test(name);
}

/** Maximum AGENTS.md file size in bytes (32 KiB per Codex spec). */
const MAX_AGENTS_MD_SIZE = 32 * 1024;
const UTF8_ENCODER = new TextEncoder();

function utf8ByteLength(text: string): number {
  return UTF8_ENCODER.encode(text).length;
}

/**
 * Truncate a string to at most `maxBytes` UTF-8 bytes without splitting a
 * multi-byte character or UTF-16 surrogate pair.
 */
function truncateToUtf8Bytes(text: string, maxBytes: number): string {
  let bytes = 0;
  let i = 0;
  while (i < text.length) {
    const cp = text.codePointAt(i)!;
    const charBytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes + charBytes > maxBytes) break;
    bytes += charBytes;
    i += cp > 0xffff ? 2 : 1;
  }
  return text.slice(0, i);
}

/**
 * Native Codex formatter.
 *
 * Generates:
 * - Root `AGENTS.md` through MarkdownInstructionFormatter
 * - `.codex/agents/<name>.toml` for each agent in @agents
 * - `.codex/config.toml` with the agent settings and the `@mcpServers` tables
 * - `.agents/skills/<name>/SKILL.md` for skills (fixture-confirmed path)
 *
 * Agent field mapping:
 * - `content` -> `developer_instructions`
 * - `reasoningEffort` -> `model_reasoning_effort`
 * - `sandboxMode` -> `sandbox_mode`
 * - `nicknameCandidates` -> `nickname_candidates`
 * - `mcpServers` -> `mcp_servers`
 * - `skills` -> `skills.config`
 */
export class CodexFormatter extends MarkdownInstructionFormatter {
  constructor() {
    super({
      name: 'codex',
      outputPath: 'AGENTS.md',
      description: 'Codex instructions (AGENTS.md + agent TOML)',
      defaultConvention: 'markdown',
      mainFileHeader: '',
      dotDir: '.agents',
      skillFileName: 'SKILL.md',
      hasAgents: true,
      hasCommands: false,
      hasSkills: true,
    });
  }

  static getSupportedVersions(): FormatterVersionMap {
    return CODEX_VERSIONS;
  }

  /**
   * Generate optional AGENTS.md v1.1 frontmatter when agentsFrontmatter is 'experimental'.
   * Reads description and tags from the @meta block.
   */
  protected override generateFrontmatter(
    ast: Program,
    options?: FormatOptions
  ): string | undefined {
    const mode = options?.targetConfig?.agentsFrontmatter;
    if (mode !== 'experimental') return undefined;

    const fields: string[] = [];
    const description = textField(ast.meta?.fields['description']);
    if (description) {
      const short = [...description].slice(0, MAX_FRONTMATTER_DESCRIPTION).join('');
      fields.push(`description: ${this.yamlDoubleQuoted(short)}`);
    }

    // Lowercase kebab-case, each tag once
    const written = ast.meta?.fields['tags'];
    const tags = (Array.isArray(written) ? nameList(written) : []).map((tag) =>
      tag
        .toLowerCase()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '')
    );
    const unique = [...new Set(tags)].filter((tag) => tag.length > 0);
    if (unique.length > 0) {
      fields.push(`tags: [${unique.map((tag) => JSON.stringify(tag)).join(', ')}]`);
    }

    return fields.length > 0 ? ['---', ...fields, '---', ''].join('\n') : undefined;
  }

  /**
   * Generate agent TOML files for Codex.
   * Overrides the base agent file generation to emit TOML instead of Markdown.
   * This is a fallback for when the full AST data is not available;
   * the format() override handles the complete field mapping.
   */
  protected override generateAgentFile(config: MarkdownAgentConfig): FormatterOutput {
    const agentData: Record<string, Value> = {
      description: config.description,
      content: {
        type: 'TextContent',
        value: config.content,
        loc: { file: '<codex>', line: 1, column: 1 },
      },
    };

    const toml = serializeAgentToml(config.name, agentData);

    return {
      path: `.codex/agents/${config.name}.toml`,
      content: toml,
    };
  }

  /** Codex keeps its own files in `.codex`; skills live in `.agents/skills`. */
  override getDotDir(): string | null {
    return '.codex';
  }

  /**
   * Override format to inject additional agent fields from the AST.
   */
  override format(ast: Program, options?: FormatOptions): FormatterOutput {
    const version = this.resolveVersion(options?.version);

    // For simple mode, just emit AGENTS.md
    if (version === 'simple') {
      let output = appendTargetHookCapabilityWarnings(
        this.formatSimple(this.resolveTextValues(ast), options),
        ast,
        this.name,
        version
      );
      output = appendAgentCapabilityWarnings(output, ast, this.name, version);
      return {
        ...output,
        maxBytes: MAX_AGENTS_MD_SIZE,
        managedOutputFiles: [
          ...new Set([
            ...(output.managedOutputFiles ?? []),
            '.codex/hooks.json',
            '.codex/config.toml',
          ]),
        ],
      };
    }

    // For multifile and full, emit AGENTS.md + agent TOMLs + skills
    const result = super.format(ast, options);

    result.maxBytes = MAX_AGENTS_MD_SIZE;
    // Validate AGENTS.md against 32 KiB UTF-8 byte limit
    const fullBytes = utf8ByteLength(result.content);
    if (fullBytes > MAX_AGENTS_MD_SIZE) {
      // Truncate to prevent oversized output and record the uncut size for PS4002
      result.content = truncateToUtf8Bytes(result.content, MAX_AGENTS_MD_SIZE);
      result.truncatedFromBytes = fullBytes;
      // The other targets of this path need the whole text
      result.rank = 4;
    }

    // Collect additional files (config + agents)
    const extraFiles: FormatterOutput[] = [];
    // Also without agents, so that the file of the last dropped one is removed
    const managedDirs: string[] = ['.codex/agents'];

    // Emit project config and hooks through their dedicated native files.
    const targetConfig = options?.targetConfig;
    const hooksBlock = ast.blocks.find((b) => b.name === 'hooks');
    const hooks = hooksBlock ? extractHooks(hooksBlock) : [];
    const hookConfig = generateCodexHookConfig(hooks);
    const hookWarnings = hooksBlock
      ? getHookCompatibilityWarnings(hooks, 'codex').map((warning) => ({
          ...warning,
          location: hooksBlock.loc,
        }))
      : [];

    // Agent name arrays resolve against the same definitions.
    const mcpServersBlock = findMcpServersBlock(ast);
    const definedMcpServers = mcpServersBlock ? extractMcpServers(mcpServersBlock) : [];
    const projectConfig = projectConfigToml(targetConfig, definedMcpServers);
    if (projectConfig.content) {
      extraFiles.push({ path: '.codex/config.toml', content: projectConfig.content });
      managedDirs.push('.codex');
    }
    const retired = retiredFiles(targetConfig, definedMcpServers);
    if (retired.length > 0) result.retiredOutputFiles = retired;

    if (Object.keys(hookConfig).length > 0) {
      extraFiles.push({
        path: '.codex/hooks.json',
        content: JSON.stringify({ hooks: hookConfig }, null, 2) + '\n',
      });
      if (!managedDirs.includes('.codex')) managedDirs.push('.codex');
    }

    // Generate .codex/plugins.json from @plugins block
    const pluginsBlock = findPluginsBlock(ast);
    if (pluginsBlock) {
      const plugins = extractPlugins(pluginsBlock);
      if (plugins.length > 0) {
        extraFiles.push({
          path: '.codex/plugins.json',
          content: serializePluginsToJson(plugins),
        });
        if (!managedDirs.includes('.codex')) managedDirs.push('.codex');
      }
    }

    // Override agent files with full TOML including all fields.
    // super.format() already applied the agent targeting, do the same here.
    const targetedAst = this.targetedAst(ast, options);
    const mcpServersByAgent: AgentMcpServers[] = [];
    const agentsBlock = targetedAst.blocks.find((b) => b.name === 'agents');
    if (agentsBlock && agentsBlock.content.type === 'ObjectContent') {
      const nativeNames = this.getNativeAgentNameMap(targetedAst);
      for (const [agentName, agentValue] of Object.entries(agentsBlock.content.properties)) {
        if (typeof agentValue !== 'object' || agentValue === null || Array.isArray(agentValue))
          continue;
        if (!isValidAgentName(agentName)) continue;
        const agent = agentValue as Record<string, Value>;
        const nativeAgentName = nativeNames.get(agentName) ?? agentName;
        mcpServersByAgent.push({
          agentName: nativeAgentName,
          servers: agentMcpServers(agent['mcpServers'], definedMcpServers),
        });
        const toml = serializeAgentToml(nativeAgentName, agent, definedMcpServers, options?.models);
        extraFiles.push({
          path: `.codex/agents/${nativeAgentName}.toml`,
          content: toml,
        });
      }
    }

    const warnings = [
      ...hookWarnings,
      ...agentsFileWarnings(targetConfig),
      ...definedMcpServers
        .filter((server) => server.transport === 'sse')
        .map(({ name }) => ({
          code: 'PS4002',
          ruleName: 'target-compatibility',
          message: `MCP server "${name}" uses transport "sse", which target "codex" does not support, and will be omitted.`,
          suggestion: 'Use a streamable HTTP endpoint with transport "http".',
          location: mcpServersBlock?.loc,
        })),
      ...getMcpFileCapabilityWarnings(
        projectConfig.written,
        this.name,
        ['headers', 'env'],
        mcpServersBlock?.loc
      ),
      ...projectConfig.skipped.map((name) => ({
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `MCP server "${name}" has no command or url and will be omitted.`,
        suggestion: 'Add a command or url to the server in @mcpServers.',
        location: mcpServersBlock?.loc,
      })),
      ...getAgentMcpCapabilityWarnings(targetedAst, mcpServersByAgent, this.name, [
        'headers',
        'env',
      ]),
    ];

    if (extraFiles.length > 0) {
      // Replace any base-generated agent files with native TOML
      const additionalFiles = (result.additionalFiles ?? []).filter(
        (f) =>
          !f.path.startsWith('.codex/agents/') &&
          f.path !== '.codex/config.toml' &&
          f.path !== '.codex/hooks.json'
      );
      return {
        ...result,
        ...(warnings.length > 0 ? { warnings: [...(result.warnings ?? []), ...warnings] } : {}),
        additionalFiles: [...additionalFiles, ...extraFiles],
        managedOutputDirectories: [...(result.managedOutputDirectories ?? []), ...managedDirs],
        managedOutputFiles: [
          ...new Set([
            ...(result.managedOutputFiles ?? []),
            '.codex/hooks.json',
            '.codex/config.toml',
          ]),
        ],
      };
    }

    return {
      ...result,
      ...(warnings.length > 0 ? { warnings: [...(result.warnings ?? []), ...warnings] } : {}),
      managedOutputDirectories: [...(result.managedOutputDirectories ?? []), ...managedDirs],
      managedOutputFiles: [
        ...new Set([
          ...(result.managedOutputFiles ?? []),
          '.codex/hooks.json',
          '.codex/config.toml',
        ]),
      ],
    };
  }
}
