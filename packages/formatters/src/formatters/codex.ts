import type { ModelsConfig, Program, Value } from '@promptscript/core';
import {
  MarkdownInstructionFormatter,
  type MarkdownAgentConfig,
} from '../markdown-instruction-formatter.js';
import type { FormatOptions, FormatterOutput, FormatterVersionMap } from '../types.js';
import {
  extractHooks,
  generateCodexHookConfig,
  getHookCompatibilityWarnings,
} from '../hook-adapters.js';
import { appendTargetHookCapabilityWarnings } from '../hook-capability-warnings.js';
import { nameList, textField } from '../text-field.js';
import { appendAgentCapabilityWarnings } from '../agent-capability-warnings.js';
import { toTargetModel } from '../model-mapping.js';
import {
  findMcpServersBlock,
  extractMcpServers,
  serializeMcpServersToJsonString,
  type McpServerDefinition,
} from '../mcp-helpers.js';
import { findPluginsBlock, extractPlugins, serializePluginsToJson } from '../plugin-helpers.js';
import { applyAgentTargeting } from '../agent-targeting.js';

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
 * Escape a string for TOML double-quoted context.
 */
function escapeTomlString(str: string): string {
  const escaped = str.replaceAll('\\', String.raw`\\`).replaceAll('"', String.raw`\"`);
  return escapeTomlControls(escaped, '\t');
}

/** Write as escapes the control characters that a TOML string cannot hold. */
function escapeTomlControls(str: string, kept: string): string {
  const escapes: Record<string, string> = { '\n': String.raw`\n`, '\r': String.raw`\r` };
  return str.replaceAll(/\p{Cc}/gu, (char) => {
    if (kept.includes(char)) return char;
    const code = char.codePointAt(0)!.toString(16).padStart(4, '0');
    return escapes[char] ?? String.raw`\u` + code;
  });
}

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
      const quoted = value
        .replaceAll('\r\n', '\n')
        .replaceAll('\\', String.raw`\\`)
        .replaceAll('"""', String.raw`\"\"\"`);
      const escaped = escapeTomlControls(quoted, '\t\n');
      return `"""\n${escaped}"""`;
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
    const pairs = entries.map(([k, v]) => `${k} = ${serializeTomlValue(v, indent)}`);
    return `{ ${pairs.join(', ')} }`;
  }
  return '""';
}

/**
 * TOML config entries for one resolved MCP server definition.
 */
function mcpServerTomlConfig(server: McpServerDefinition): Record<string, unknown> {
  const config: Record<string, unknown> = {};
  if (server.command) config['command'] = server.command;
  if (server.url) config['url'] = server.url;
  if (server.headers) config['headers'] = server.headers;
  if (server.env) config['env'] = server.env;
  return config;
}

/**
 * developer_instructions lines from the portable content field.
 */
function agentInstructionsLines(content: Value | undefined): string[] {
  // A text block keeps its own white space.
  const isBlock =
    content !== null &&
    typeof content === 'object' &&
    (content as { type?: string }).type === 'TextContent';
  const text = isBlock ? ((content as { value?: string }).value ?? '') : textField(content);
  return text === undefined ? [] : [`developer_instructions = ${serializeTomlValue(text)}`];
}

/**
 * TOML table header for one MCP server name.
 *
 * Bare TOML keys allow alphanumerics, hyphens, and underscores; any other
 * character (a dot in "team.fs", a space) must be quoted or the header
 * turns into nested table segments instead of the literal key.
 */
function mcpServerTomlTableHeader(serverName: string): string {
  return /^[A-Za-z0-9_-]+$/.test(serverName)
    ? `[mcp_servers.${serverName}]`
    : `[mcp_servers."${escapeTomlString(serverName)}"]`;
}

/**
 * TOML table lines for one MCP server config.
 */
function mcpServerTableLines(serverName: string, config: Record<string, unknown>): string[] {
  return [
    mcpServerTomlTableHeader(serverName),
    ...Object.entries(config).map(([key, val]) => `${key} = ${serializeTomlValue(val)}`),
  ];
}

/**
 * mcp_servers section lines from the mcpServers field.
 *
 * Accepts an inline object of server configs or the canonical array of
 * server names; names resolve against the top-level @mcpServers block
 * through `resolvedMcpServers`, and names without a definition are omitted.
 */
function agentMcpServerLines(
  mcpServers: Value | undefined,
  resolvedMcpServers?: ReadonlyMap<string, Record<string, unknown>>
): string[] {
  const isInline = textField(mcpServers) === undefined && !Array.isArray(mcpServers);
  if (isInline && mcpServers !== null && typeof mcpServers === 'object') {
    const servers = mcpServers as Record<string, unknown>;
    return Object.entries(servers)
      .filter(([, config]) => config !== null && typeof config === 'object')
      .flatMap(([name, config]) => mcpServerTableLines(name, config as Record<string, unknown>));
  }
  return nameList(mcpServers).flatMap((serverName) => {
    const config = resolvedMcpServers?.get(serverName);
    return config ? mcpServerTableLines(serverName, config) : [];
  });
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
  resolvedMcpServers?: ReadonlyMap<string, Record<string, unknown>>,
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
  const serverTables = agentMcpServerLines(agent['mcpServers'], resolvedMcpServers);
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

/**
 * Native Codex formatter.
 *
 * Generates:
 * - Root `AGENTS.md` through MarkdownInstructionFormatter
 * - `.codex/agents/<name>.toml` for each agent in @agents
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

    const metaBlock = ast.blocks.find((b) => b.name === 'meta');
    if (!metaBlock || metaBlock.content.type !== 'ObjectContent') return undefined;

    const props = metaBlock.content.properties;
    const description = props['description'];
    const tags = props['tags'];

    const lines: string[] = ['---'];

    if (typeof description === 'string') {
      // Enforce description length (max 500 chars per AGENTS.md spec)
      const truncated = description.slice(0, 500);
      lines.push(`description: "${truncated.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`);
    }

    if (Array.isArray(tags)) {
      const uniqueTags = [...new Set(tags.filter((t): t is string => typeof t === 'string'))];
      if (uniqueTags.length > 0) {
        // Normalize tags to lowercase kebab-case
        const normalized = uniqueTags.map((t) =>
          t
            .toLowerCase()
            .replace(/\s+/g, '-')
            .replace(/[^a-z0-9-]/g, '')
        );
        const valid = normalized.filter((t) => t.length > 0);
        if (valid.length > 0) {
          lines.push(`tags: [${valid.map((t) => `"${t}"`).join(', ')}]`);
        }
      }
    }

    lines.push('---');
    lines.push('');

    return lines.join('\n');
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

    // Validate AGENTS.md against 32 KiB limit
    if (result.content.length > MAX_AGENTS_MD_SIZE) {
      // Truncate to prevent oversized output; the validator should catch this earlier
      result.content = result.content.slice(0, MAX_AGENTS_MD_SIZE);
    }

    // Collect additional files (config + agents)
    const extraFiles: FormatterOutput[] = [];
    const managedDirs: string[] = [];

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

    if (
      targetConfig &&
      (targetConfig.maxThreads || targetConfig.maxDepth || targetConfig.agentsFile)
    ) {
      const configLines: string[] = [];
      if (typeof targetConfig?.maxThreads === 'number' && targetConfig.maxThreads > 0) {
        configLines.push(`max_threads = ${Math.floor(targetConfig.maxThreads)}`);
      }
      if (typeof targetConfig?.maxDepth === 'number' && targetConfig.maxDepth > 0) {
        configLines.push(`max_depth = ${Math.floor(targetConfig.maxDepth)}`);
      }
      if (typeof targetConfig?.agentsFile === 'string' && targetConfig.agentsFile.length > 0) {
        configLines.push(`agents_file = "${escapeTomlString(targetConfig.agentsFile)}"`);
      }
      if (configLines.length > 0) {
        extraFiles.push({
          path: '.codex/config.toml',
          content: configLines.join('\n') + '\n',
        });
        managedDirs.push('.codex');
      }
    }

    if (Object.keys(hookConfig).length > 0) {
      extraFiles.push({
        path: '.codex/hooks.json',
        content: JSON.stringify({ hooks: hookConfig }, null, 2) + '\n',
      });
      if (!managedDirs.includes('.codex')) managedDirs.push('.codex');
    }

    // Generate .codex/mcp.json from top-level @mcpServers block; agent name
    // arrays resolve against the same definitions.
    const mcpServersBlock = findMcpServersBlock(ast);
    const definedMcpServers = mcpServersBlock ? extractMcpServers(mcpServersBlock) : [];
    if (definedMcpServers.length > 0) {
      extraFiles.push({
        path: '.codex/mcp.json',
        content: serializeMcpServersToJsonString(definedMcpServers),
      });
      managedDirs.push('.codex');
    }
    const resolvedMcpServers = new Map(
      definedMcpServers.map((server) => [server.name, mcpServerTomlConfig(server)])
    );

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
    const targetedAst = applyAgentTargeting(ast, this.name, options?.targetConfig);
    const agentsBlock = targetedAst.blocks.find((b) => b.name === 'agents');
    if (agentsBlock && agentsBlock.content.type === 'ObjectContent') {
      const nativeNames = this.getNativeAgentNameMap(targetedAst);
      for (const [agentName, agentValue] of Object.entries(agentsBlock.content.properties)) {
        if (typeof agentValue !== 'object' || agentValue === null || Array.isArray(agentValue))
          continue;
        if (!isValidAgentName(agentName)) continue;
        const agent = agentValue as Record<string, Value>;
        const nativeAgentName = nativeNames.get(agentName) ?? agentName;
        const toml = serializeAgentToml(
          nativeAgentName,
          agent,
          resolvedMcpServers,
          options?.models
        );
        extraFiles.push({
          path: `.codex/agents/${nativeAgentName}.toml`,
          content: toml,
        });
      }
      if (extraFiles.some((f) => f.path.startsWith('.codex/agents/'))) {
        managedDirs.push('.codex/agents');
      }
    }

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
        ...(hookWarnings.length > 0
          ? { warnings: [...(result.warnings ?? []), ...hookWarnings] }
          : {}),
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
      ...(hookWarnings.length > 0
        ? { warnings: [...(result.warnings ?? []), ...hookWarnings] }
        : {}),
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
