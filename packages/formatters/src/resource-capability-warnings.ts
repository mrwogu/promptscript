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
  MCP_ENV_REFERENCES,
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
    ...getEnvReferenceWarnings(ast, target),
    ...getTimeoutWarnings(ast, target, resolvedVersion),
  ];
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
    .filter(({ timeoutMs = CLAUDE_MIN_TIMEOUT_MS }) => timeoutMs < CLAUDE_MIN_TIMEOUT_MS)
    .map((server) => ({
      code: 'PS4002',
      ruleName: 'target-compatibility',
      message: `MCP server "${server.name}": "timeoutMs" is below ${CLAUDE_MIN_TIMEOUT_MS}, the shortest "timeout" of ".mcp.json". It will be omitted.`,
      suggestion: `Use ${CLAUDE_MIN_TIMEOUT_MS} or more.`,
      location: block.loc,
    }));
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
