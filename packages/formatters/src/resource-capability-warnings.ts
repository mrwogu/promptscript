import {
  isKnownTarget,
  isPromptTarget,
  isToolSettingsTable,
  malformedToolLists,
  resolveTargetVersion,
  TARGET_CAPABILITIES,
  type KnownTarget,
  type Block,
  type Program,
  type TargetResourceCapability,
  type Value,
} from '@promptscript/core';
import {
  CLAUDE_MIN_TIMEOUT_MS,
  extractMcpServers,
  findMcpServersBlock,
  isServerOff,
  limitKeys,
  MCP_ENV_REFERENCES,
  MCP_FILE_KEYS,
  toolNamePart,
  type McpServerDefinition,
} from './mcp-helpers.js';
import type { FormatterOutput, FormatterWarning } from './types.js';

/**
 * Blocks that a target emits as separate resource files. A target that has no
 * such resource, or a version outside the resource's version list, drops the
 * block from the output.
 */
const RESOURCE_BLOCKS = [
  { block: 'skills', kind: 'skills', label: 'skill' },
  { block: 'mcpServers', kind: 'mcp', label: 'MCP' },
  { block: 'plugins', kind: 'plugins', label: 'plugin' },
] as const satisfies readonly {
  block: string;
  kind: TargetResourceCapability['kind'];
  label: string;
}[];

function hasEntries(block: Block): boolean {
  if (block.content.type !== 'ObjectContent' && block.content.type !== 'MixedContent') {
    return false;
  }
  return Object.keys(block.content.properties).some((key) => !key.startsWith('__'));
}

/**
 * Warn when `@skills`, `@mcpServers` or `@plugins` is authored but the target,
 * or the resolved target version, cannot emit it.
 *
 * @internal
 */
export function getResourceCapabilityWarnings(
  ast: Program,
  target: string,
  version: string | undefined
): FormatterWarning[] {
  if (!isKnownTarget(target) || isPromptTarget(target)) return [];

  const capability = TARGET_CAPABILITIES[target];
  const resolvedVersion = resolveTargetVersion(capability, version);
  const warnings: FormatterWarning[] = [];

  for (const { block: blockName, kind, label } of RESOURCE_BLOCKS) {
    const block = ast.blocks.find((candidate) => candidate.name === blockName);
    if (!block || !hasEntries(block)) continue;
    // These targets already report the block through unsupported-block warnings.
    if (capability.unsupportedBlocks.includes(blockName)) continue;

    const resource = capability.resources.find((candidate) => candidate.kind === kind);
    if (!resource) {
      warnings.push({
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `Target "${target}" has no native ${label} output and will omit @${blockName}.`,
        suggestion: `Compile a target with ${label} output or configure it in the tool directly.`,
        location: block.loc,
      });
    } else if (!resource.versions.includes(resolvedVersion)) {
      warnings.push({
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `Target "${target}" version "${resolvedVersion}" cannot emit @${blockName} and will omit it.`,
        suggestion: `Use a version that emits ${label} output: ${resource.versions.join(', ')}.`,
        location: block.loc,
      });
    }
  }

  return [
    ...warnings,
    ...getToolListWarnings(ast, target),
    ...(writesMcpFile(target, version)
      ? [
          ...getFileLimitWarnings(ast, target),
          ...getUnconfirmedLimitWarnings(ast, target),
          ...getUnreadFileWarnings(ast, target),
        ]
      : []),
    ...getEnvReferenceWarnings(ast, target),
    ...getTimeoutWarnings(ast, target, resolvedVersion),
  ];
}

/** Whether the formatter of a target writes an MCP file for a version. */
function writesMcpFile(target: KnownTarget, version: string | undefined): boolean {
  const capability = TARGET_CAPABILITIES[target];
  const resolved = resolveTargetVersion(capability, version);
  return capability.resources.some(
    (resource) => resource.kind === 'mcp' && resource.versions.includes(resolved)
  );
}

/** What `extractMcpServers` does not take of the tool lists of a server. */
function getToolListWarnings(ast: Program, target: KnownTarget): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  if (!block) return [];
  if (!TARGET_CAPABILITIES[target].resources.some((resource) => resource.kind === 'mcp')) return [];

  const servers = 'properties' in block.content ? block.content.properties : {};
  return Object.entries(servers).flatMap(([name, value]) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return [];
    const server = value as Record<string, Value>;
    const warn = (message: string, suggestion: string): FormatterWarning => ({
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: `MCP server "${name}"${message}`,
      suggestion,
      location: block.loc,
    });
    const malformed = malformedToolLists(server).map((field) =>
      warn(
        ` is left out, because "${field}" is not a list of tool names.`,
        'Write a list of tool names.'
      )
    );
    if (!isToolSettingsTable(server['tools'])) return malformed;
    const table = `: the "tools" table is not applied by target "${target}".`;
    return [...malformed, warn(table, 'Set this in the MCP settings of the target.')];
  });
}

/**
 * Timeouts which are too short for `.mcp.json`. Grok writes the same file as Claude,
 * so the message names the file and the compiler reports it once for both.
 */
function getTimeoutWarnings(
  ast: Program,
  target: KnownTarget,
  version: string
): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  if (!block || (target !== 'claude' && target !== 'grok')) return [];
  const mcp = TARGET_CAPABILITIES[target].resources.find(({ kind }) => kind === 'mcp');
  if (!mcp?.versions.includes(version)) return [];

  return extractMcpServers(block)
    .filter(
      (server) =>
        !isServerOff(server) && (server.timeoutMs ?? CLAUDE_MIN_TIMEOUT_MS) < CLAUDE_MIN_TIMEOUT_MS
    )
    .map((server) => ({
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: `MCP server "${server.name}": "timeoutMs" is below ${CLAUDE_MIN_TIMEOUT_MS}, the shortest "timeout" of ".mcp.json". It will be omitted.`,
      suggestion: `Use ${CLAUDE_MIN_TIMEOUT_MS} or more.`,
      location: block.loc,
    }));
}

/** Targets which document no project MCP file, with where their servers are set. */
const UNREAD_MCP_FILES: Partial<Record<KnownTarget, string>> = {
  cline: 'the user-level "cline_mcp_settings.json"',
  goose: '"~/.config/goose/config.yaml"',
  openhands: 'the MCP settings of OpenHands',
};

function quoteAll(names: readonly string[]): string {
  return names.map((name) => `"${name}"`).join(', ');
}

/** Tool lists which the MCP file of a target does not apply. */
function getFileLimitWarnings(ast: Program, target: KnownTarget): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  // The Codex formatter writes and reports the limits itself
  if (!block || target === 'codex') return [];

  const keys = MCP_FILE_KEYS[target] ?? {};
  return extractMcpServers(block).flatMap((server) => {
    if (isServerOff(server)) return [];
    const unwritten = limitKeys(server).filter(
      (key) => key !== 'disabled' && keys[key] === undefined
    );
    // No tool documents `*` in its list of disabled tools
    const patterns = keys.disabledTools
      ? (server.disabledTools ?? []).filter((tool) => tool.includes('*'))
      : [];
    const parts = unwritten.map((key) => `"${key}"`);
    if (patterns.length > 0) {
      parts.push(`the patterns ${quoteAll(patterns)} of "disabledTools"`);
    }
    if (parts.length === 0) return [];
    return [
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `MCP server "${server.name}": target "${target}" does not apply ${parts.join(' and ')} from its MCP file, so the tools are not limited there.`,
        suggestion:
          target === 'claude'
            ? describeDenyRules(server)
            : 'Turn the tools off in the MCP settings of the target.',
        location: block.loc,
      },
    ];
  });
}

/** Lists of disabled tools which are written, but not confirmed by the docs of the target. */
function getUnconfirmedLimitWarnings(ast: Program, target: KnownTarget): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  const path = TARGET_CAPABILITIES[target].mcpConfigPath;
  if (!block || !path || !MCP_FILE_KEYS[target]?.unconfirmed) return [];

  return extractMcpServers(block).flatMap((server) => {
    // A pattern has its own warning
    const hasDisabledTool = server.disabledTools?.some((tool) => !tool.includes('*')) ?? false;
    if (isServerOff(server) || !hasDisabledTool) return [];
    return [
      {
        code: 'PS4002',
        ruleName: 'target-compatibility',
        message: `MCP server "${server.name}": the documentation of target "${target}" does not confirm "disabledTools" for "${path}", so the tools may still be on there.`,
        suggestion: 'Check the tools in the MCP settings of the target, and turn them off there.',
        location: block.loc,
      },
    ];
  });
}

/** The `permissions.deny` rules which keep the limits of a server in Claude Code. */
function describeDenyRules(server: McpServerDefinition): string {
  const { name, enabledTools, disabledTools = [] } = server;
  const prefix = `mcp__${toolNamePart(name)}__`;
  // A deny rule may have `*` in the tool part
  const rules = disabledTools.map(
    (tool) => `"${prefix}${tool.split('*').map(toolNamePart).join('*')}"`
  );
  const place = '"settings.permissions.deny" of the claude target';
  if (rules.length === 0) return `Add each tool to turn off to ${place}, as "${prefix}<tool>".`;
  const others =
    enabledTools && !enabledTools.includes('*')
      ? ` Also deny each other tool which "enabledTools" does not name, as "${prefix}<tool>".`
      : '';
  return `Add ${rules.join(', ')} to ${place}.${others}`;
}

function getUnreadFileWarnings(ast: Program, target: KnownTarget): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  const place = UNREAD_MCP_FILES[target];
  const path = TARGET_CAPABILITIES[target].mcpConfigPath;
  if (!block || !place || !path || extractMcpServers(block).length === 0) return [];

  return [
    {
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: `Target "${target}" documents no project MCP file, so it is not expected to read "${path}".`,
      suggestion: `Add the servers to ${place}.`,
      location: block.loc,
    },
  ];
}

/** `fromEnv` values which the MCP file of a target cannot express. */
function getEnvReferenceWarnings(ast: Program, target: KnownTarget): FormatterWarning[] {
  const block = findMcpServersBlock(ast);
  // The Codex formatter reports what its own keys cannot hold
  if (!block || target === 'codex' || MCP_ENV_REFERENCES[target]) return [];
  if (!TARGET_CAPABILITIES[target].resources.some((resource) => resource.kind === 'mcp')) return [];

  return extractMcpServers(block).flatMap((server) =>
    Object.keys(server.envFrom ?? {}).map((key) => ({
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: `MCP server "${server.name}": env "${key}" uses "fromEnv", which the MCP file of target "${target}" cannot express. It will be omitted.`,
      suggestion: 'Set the variable in the MCP settings of the tool.',
      location: block.loc,
    }))
  );
}

/** @internal */
export function appendResourceCapabilityWarnings(
  output: FormatterOutput,
  ast: Program,
  target: string,
  version: string | undefined
): FormatterOutput {
  const warnings = getResourceCapabilityWarnings(ast, target, version);
  if (warnings.length === 0) return output;
  return {
    ...output,
    warnings: [...(output.warnings ?? []), ...warnings],
  };
}
