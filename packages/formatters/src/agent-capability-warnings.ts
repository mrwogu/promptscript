import {
  CANONICAL_AGENT_FIELDS,
  getAgentFieldStatus,
  isKnownTarget,
  isReferenceValue,
  listAgentFieldSupportTargets,
  isToolSettingsTable,
  malformedToolLists,
  plainName,
  plainValue,
  TARGET_CAPABILITIES,
  type CanonicalAgentField,
  type KnownTarget,
  type Program,
  type SourceLocation,
  type TargetResourceCapability,
  type Value,
} from '@promptscript/core';
import {
  isInlineServerMap,
  isUnreadableMcpEntry,
  definedMcpServers,
  findMcpServersBlock,
  hasToolPattern,
  limitKeys,
  quoteToolNames,
  writtenLimit,
  parseAgentMcpEntries,
  toCodexHeaders,
  type AgentMcpEntry,
  type McpServerDefinition,
  type McpServerLimits,
  CLAUDE_MIN_TIMEOUT_MS,
} from './mcp-helpers.js';
import type { DeniedMcpServer, DroppedMcpTools, SharedMcpName } from './claude-mcp-access.js';
import type { UnclearMcpTools } from './claude-mcp-names.js';
import type { FormatterOutput, FormatterWarning } from './types.js';

/**
 * Stable diagnostic code for `@agents` compatibility warnings.
 *
 * PS4002 is the hook compatibility code; agent field loss gets its own code
 * so CI can tell the two surfaces apart.
 */
const AGENT_COMPATIBILITY_CODE = 'PS4003';

export interface AgentCapabilityWarningOptions {
  /**
   * Suppress the block-level omission warning when the target already
   * reports the `@agents` block through its unsupported-block diagnostics.
   */
  readonly blockWarningHandled?: boolean;
}

interface AgentBlockEntry {
  readonly name: string;
  readonly fields: Readonly<Record<string, Value>>;
}

function collectAgentEntries(ast: Program): {
  readonly location: SourceLocation;
  readonly entries: readonly AgentBlockEntry[];
} | null {
  const agentsBlock = ast.blocks.find((block) => block.name === 'agents');
  if (!agentsBlock) return null;

  const entries: AgentBlockEntry[] = [];
  if (agentsBlock.content.type === 'ObjectContent' || agentsBlock.content.type === 'MixedContent') {
    for (const [name, value] of Object.entries(agentsBlock.content.properties)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        // Skip resolver-injected internals such as __outputDir.
        const fields = Object.fromEntries(
          Object.entries(value as Record<string, Value>).filter(([key]) => !key.startsWith('__'))
        );
        entries.push({ name, fields });
      }
    }
  }
  return { location: agentsBlock.loc, entries };
}

function describeFieldSupport(field: CanonicalAgentField): string {
  const support = listAgentFieldSupportTargets(field);
  const parts: string[] = [];
  if (support.emitted.length > 0) {
    parts.push(`emitted by ${support.emitted.join(', ')}`);
  }
  if (support.transformed.length > 0) {
    parts.push(`transformed by ${support.transformed.join(', ')}`);
  }
  return parts.length > 0 ? `Field support: ${parts.join('; ')}.` : '';
}

/**
 * Block-level omission warning for a target without native agent output, or
 * for a version that does not emit agent files.
 */
function describeBlockOmission(
  agentsResource: TargetResourceCapability | undefined,
  target: string,
  version: string,
  location: SourceLocation,
  options: AgentCapabilityWarningOptions | undefined
): FormatterWarning[] {
  if (!agentsResource) {
    if (options?.blockWarningHandled) return [];
    return [
      {
        code: AGENT_COMPATIBILITY_CODE,
        ruleName: 'agent-compatibility',
        message: `Target "${target}" has no native agent output and will omit @agents.`,
        suggestion:
          'Compile a target with agent support or move agent guidance into instruction blocks.',
        location,
      },
    ];
  }

  return [
    {
      code: AGENT_COMPATIBILITY_CODE,
      ruleName: 'agent-compatibility',
      message: `Target "${target}" version "${version}" cannot emit @agents and will omit it.`,
      suggestion: `Use a version that emits agents: ${agentsResource.versions.join(', ')}.`,
      location,
    },
  ];
}

/**
 * Field-loss warning for one authored field, or undefined when the target
 * can represent it.
 */
function describeFieldLoss(
  agentName: string,
  field: string,
  target: KnownTarget,
  location: SourceLocation
): FormatterWarning | undefined {
  // description and content are portable on every native target.
  if (field === 'description' || field === 'content') return undefined;

  const isCanonical = CANONICAL_AGENT_FIELDS.includes(field as CanonicalAgentField);
  const status = isCanonical
    ? getAgentFieldStatus(target, field as CanonicalAgentField)
    : 'not-supported';
  if (status !== 'not-supported') return undefined;

  return {
    code: AGENT_COMPATIBILITY_CODE,
    ruleName: 'agent-compatibility',
    message: `Agent "${agentName}": field "${field}" is not supported by target "${target}" and will be omitted.`,
    suggestion: isCanonical
      ? describeFieldSupport(field as CanonicalAgentField)
      : 'Not a canonical @agents field; remove it or model it through a supported block.',
    location,
  };
}

function collectEntryFieldWarnings(
  entry: AgentBlockEntry,
  target: KnownTarget,
  location: SourceLocation
): FormatterWarning[] {
  const warnings: FormatterWarning[] = [];
  for (const field of Object.keys(entry.fields)) {
    const warning = describeFieldLoss(entry.name, field, target, location);
    if (warning) warnings.push(warning);
  }
  return warnings;
}

/**
 * Report `@agents` data a target cannot represent.
 *
 * A target without native agent output, or a version that does not emit
 * agent files, reports the whole block. Native targets report every
 * authored field the target drops, canonical or not, so no loss stays
 * silent.
 */
export function getAgentCapabilityWarnings(
  ast: Program,
  target: string,
  version: string,
  options?: AgentCapabilityWarningOptions
): FormatterWarning[] {
  const agentsBlock = collectAgentEntries(ast);
  if (!agentsBlock || !isKnownTarget(target)) return [];

  const agentsResource = TARGET_CAPABILITIES[target].resources.find(
    (resource) => resource.kind === 'agents'
  );
  // Undefined resource (no native agents) and a version outside the
  // resource's emission list both report the whole block.
  if (!agentsResource?.versions.includes(version)) {
    return describeBlockOmission(agentsResource, target, version, agentsBlock.location, options);
  }

  const mcpBlock = findMcpServersBlock(ast);
  const servers = mcpBlock ? definedMcpServers(mcpBlock) : [];
  return agentsBlock.entries.flatMap((entry) => [
    ...collectEntryFieldWarnings(entry, target, agentsBlock.location),
    ...collectEntryMcpWarnings(entry, target, agentsBlock.location, servers),
  ]);
}

/** The MCP servers a target writes into the file of one agent. */
export interface AgentMcpServers {
  readonly agentName: string;
  readonly servers: readonly McpServerDefinition[];
  /** Fields of inline entries, or whole servers without a `field`, which are left out. */
  readonly omitted?: readonly {
    readonly server: string;
    readonly field?: string;
    /** A limit the file cannot hold, so the whole server is left out. */
    readonly limit?: string;
  }[];
  /** Servers whose tools are all denied, although only some were limited. */
  readonly denied?: readonly DeniedMcpServer[];
  readonly shared?: readonly SharedMcpName[];
  readonly dropped?: readonly DroppedMcpTools[];
  readonly unclear?: readonly UnclearMcpTools[];
}

function agentCompatibilityWarning(
  message: string,
  suggestion: string,
  location: SourceLocation | undefined
): FormatterWarning {
  return {
    code: AGENT_COMPATIBILITY_CODE,
    ruleName: 'agent-compatibility',
    message,
    suggestion,
    location,
  };
}

const MCP_SETTINGS_SUGGESTION = 'Set this in the MCP settings of the target, or remove the field.';

function describeLimitLoss(
  prefix: string,
  target: string,
  limit: string,
  location: SourceLocation | undefined
): FormatterWarning {
  const message =
    limit === 'disabled'
      ? `${prefix} is disabled and will be omitted, because target "${target}" cannot mark it as disabled.`
      : `${prefix} is left out, because target "${target}" cannot limit it with "${limit}".`;
  const inherited =
    target === 'github' ? ' The agent can still get the server from other MCP settings.' : '';
  return agentCompatibilityWarning(`${message}${inherited}`, MCP_SETTINGS_SUGGESTION, location);
}

const TEXT_REFERENCE = /\$\{([A-Za-z_]\w*)(?::-[^}]*)?\}/g;

/** `$NAME` as a whole value, also after a scheme such as `Bearer` or a flag. */
const BARE_REFERENCE = /^(?:\w+ |--?[\w-]+=)?\$([A-Za-z_]\w*)$/;

/** `${{ secrets.NAME }}` and `${{ vars.NAME }}`. */
const ACTIONS_REFERENCE = /\$\{\{\s*(?:secrets|vars)\.([A-Za-z_]\w*)\s*\}\}/g;

const IGNORED_DISABLED_SERVER =
  'The server is written as disabled, which current Codex does not apply from an agent file. The agent gets the MCP servers of the session.';

/** A pattern other than `*`, which disables the server without losing anything. */
function isHiddenPattern(tools: readonly string[] | undefined): boolean {
  return hasToolPattern(tools) && !tools?.includes('*');
}

/** `${NAME}` and `${{ secrets.NAME }}` anywhere in a text. */
const BRACED_REFERENCE = /\$\{(?:\{\s*)?[A-Za-z_]/;

/** References in a stdio server, which Codex does not expand. */
function describeTextReferences(
  prefix: string,
  { command = [], env = {} }: McpServerDefinition,
  location: SourceLocation | undefined
): FormatterWarning[] {
  const warn = (part: string, suggestion: string): FormatterWarning =>
    agentCompatibilityWarning(
      `${prefix} ${part} has a variable reference which target "codex" does not expand. Codex sends it as text.`,
      suggestion,
      location
    );
  const warnings = Object.entries(env)
    // The key of the same name is forwarded through env_vars
    .filter(
      ([key, value]) => value !== `\${${key}}` && (value.includes('${') || isReferenceValue(value))
    )
    .map(([key]) => warn(`env "${key}"`, 'Use { fromEnv: "NAME" } with the name of the env key.'));
  if (command.some((part) => BRACED_REFERENCE.test(part) || isReferenceValue(part))) {
    warnings.push(
      warn(
        'command',
        'Pass the variable with { fromEnv: "NAME" } in env and let the server read it.'
      )
    );
  }
  return warnings;
}

/** What the server table of Codex cannot express, apart from whole fields. */
function describeCodexLoss(
  prefix: string,
  server: McpServerDefinition,
  location: SourceLocation | undefined,
  disabledResult: string
): FormatterWarning[] {
  const warn = (message: string, suggestion: string): FormatterWarning =>
    agentCompatibilityWarning(`${prefix} ${message}`, suggestion, location);
  const warnings = isHiddenPattern(server.disabledTools)
    ? [
        warn(
          `has a pattern in "disabledTools", which target "codex" is not known to support. ${disabledResult}`,
          'Name each tool in full.'
        ),
      ]
    : [];
  if (server.transport === 'stdio') {
    return [
      ...warnings,
      ...describeTextReferences(prefix, server, location),
      ...Object.entries(server.envFrom ?? {})
        .filter(([key, variable]) => key !== variable)
        .map(([key]) =>
          warn(
            `env "${key}" reads another variable, which target "codex" cannot express. It will be omitted.`,
            'Give the env key the name of the variable.'
          )
        ),
    ];
  }
  const { textHeaders, repeatedHeaders } = toCodexHeaders(server.headers ?? {});
  warnings.push(
    ...repeatedHeaders.map((header) =>
      warn(
        `header "${header}" repeats "Authorization" in another case and will be omitted.`,
        'Keep one Authorization header.'
      )
    ),
    ...textHeaders.map((header) =>
      warn(
        `header "${header}" has a variable reference which target "codex" does not expand. Codex sends it as text.`,
        'Use "${NAME}" as the whole value, or "Bearer ${NAME}" in Authorization.'
      )
    )
  );
  if (BRACED_REFERENCE.test(server.url ?? '')) {
    warnings.push(
      warn(
        'url has a variable reference which target "codex" does not expand. Codex sends it as text.',
        'Write the URL in full, or send the variable in a header with "${NAME}" as the whole value, which is written to env_http_headers.'
      )
    );
  }
  return warnings;
}

/** Grok writes the agent files of Claude too, so the message names the file. */
function describeShortTimeout(
  prefix: string,
  { timeoutMs = CLAUDE_MIN_TIMEOUT_MS }: McpServerDefinition,
  location: SourceLocation | undefined
): FormatterWarning[] {
  if (timeoutMs >= CLAUDE_MIN_TIMEOUT_MS) return [];
  return [
    agentCompatibilityWarning(
      `${prefix} field "timeoutMs" is below ${CLAUDE_MIN_TIMEOUT_MS}, the shortest "timeout" of ".claude/agents", and will be omitted.`,
      `Use ${CLAUDE_MIN_TIMEOUT_MS} or more.`,
      location
    ),
  ];
}

/** What the server table of an agent file loses of one server. */
function describeServerLoss(
  prefix: string,
  server: McpServerDefinition,
  target: string,
  fields: readonly AgentMcpField[],
  location: SourceLocation | undefined,
  /** What a pattern which disables the server means for this file. */
  disabledResult: string
): FormatterWarning[] {
  if (server.disabled && fields.includes('disabled')) {
    return [describeLimitLoss(prefix, target, 'disabled', location)];
  }
  const warn = (message: string, suggestion = MCP_SETTINGS_SUGGESTION): FormatterWarning =>
    agentCompatibilityWarning(`${prefix} ${message}`, suggestion, location);
  if (target === 'codex' && server.transport === 'sse') {
    return [
      warn(
        `uses transport "sse", which target "codex" does not support, and will be omitted.`,
        'Use a streamable HTTP endpoint with transport "http".'
      ),
    ];
  }
  const stdio = server.transport === 'stdio';
  const variables = Object.entries(server.envFrom ?? {});

  const warnings = fields
    .filter((field) => {
      if (field === 'headers') return stdio && server.headers !== undefined;
      if (field === 'env') return !stdio && (server.env !== undefined || variables.length > 0);
      return field !== 'disabled' && server[field] !== undefined;
    })
    .map((field) =>
      warn(`field "${field}" is not supported by target "${target}" and will be omitted.`)
    );

  if (target === 'codex') {
    warnings.push(...describeCodexLoss(prefix, server, location, disabledResult));
  }
  if (target === 'github') {
    // GitHub replaces references in every text of a server
    const texts: (readonly [string, string | undefined])[] = [
      ...Object.entries(server.env ?? {}).map(([key, text]) => [`env "${key}"`, text] as const),
      ...Object.entries((stdio ? undefined : server.headers) ?? {}).map(
        ([key, text]) => [`header "${key}"`, text] as const
      ),
      ...(server.command ?? []).map((text) => ['an argument', text] as const),
      ['the url', server.url],
    ];
    const unpassed = new Set([
      ...variables
        .filter(([, variable]) => !isPassedByGitHub(variable))
        .map(([key]) => `env "${key}"`),
      ...texts.filter(([, text]) => hasUnpassedReference(text ?? '')).map(([what]) => what),
    ]);
    warnings.push(
      ...[...unpassed].map((what) =>
        warn(
          `${what} reads a variable which target "github" does not pass on.`,
          'Use a variable whose name starts with "COPILOT_MCP_".'
        )
      )
    );
  }
  if (target === 'claude') warnings.push(...describeShortTimeout(prefix, server, location));
  return warnings;
}

function isPassedByGitHub(variable: string): boolean {
  return variable.startsWith('COPILOT_MCP_');
}

/** Whether a text has a reference to a variable which GitHub does not pass on. */
function hasUnpassedReference(text: string): boolean {
  const names = [TEXT_REFERENCE, ACTIONS_REFERENCE].flatMap((pattern) =>
    [...text.matchAll(pattern)].map(([, name]) => name!)
  );
  const bare = BARE_REFERENCE.exec(text)?.[1];
  return [...names, ...(bare === undefined ? [] : [bare])].some((name) => !isPassedByGitHub(name));
}

type AgentMcpField = 'disabled' | 'disabledTools' | 'timeoutMs' | 'headers' | 'env';

function describeDroppedTools(
  agentName: string,
  { server, tools, deniedByEntry, limit, pattern }: DroppedMcpTools,
  location: SourceLocation | undefined
): FormatterWarning {
  let reason = 'the "tools" list of the agent does not allow it';
  let suggestion = 'Add the tool to the "tools" list, or remove it from the entry.';
  if (pattern !== undefined) {
    const shown = plainName(pattern);
    const what = shown === undefined ? 'a pattern' : `the pattern "${shown}"`;
    reason = `the "tools" list of the agent has it only in ${what}, which cannot be kept`;
    suggestion = 'Name the tool in full in the "tools" list.';
  }
  if (limit !== undefined) {
    reason = `of ${limit}`;
    suggestion = 'Change the limit, or remove the tool from the agent.';
  }
  if (deniedByEntry) {
    reason = '"disabledTools" of the entry names it';
    suggestion = 'Remove the tool from one of the two lists of the entry.';
  }
  return agentCompatibilityWarning(
    `Agent "${agentName}": MCP server "${server}" does not get ${quoteToolNames(tools)}, because ${reason}.`,
    suggestion,
    location
  );
}

function describeDeniedServer(
  agentName: string,
  { server, field, reason, grant = '' }: DeniedMcpServer,
  target: string,
  location: SourceLocation | undefined
): FormatterWarning {
  const prefix = `Agent "${agentName}": MCP server "${server}"`;
  const result = 'The agent gets no tool of this server.';
  const causes = {
    pattern: {
      message: `has a pattern in "${field}", which target "${target}" is not known to support.`,
      suggestion: 'Name each tool in full.',
    },
    list: {
      message: `is limited with "${field}", which target "${target}" can keep only with a "tools" list without patterns which match the server.`,
      suggestion: 'Add such a "tools" list to the agent.',
    },
    shorter: {
      message: `is limited with "${field}", but ${quoteToolNames([grant])} in the "tools" list of the agent also allows its other tools.`,
      suggestion: `Name each tool in the "tools" list in place of ${quoteToolNames([grant])}, or rename one of the servers.`,
    },
    empty: {
      message: `is limited with "${field}", which leaves nothing in the "tools" list of the agent. An agent without tools may not start.`,
      suggestion: 'Add a tool which is not denied to the "tools" list of the agent.',
    },
  };
  const { message, suggestion } = causes[reason];
  return agentCompatibilityWarning(`${prefix} ${message} ${result}`, suggestion, location);
}

/**
 * Report MCP server fields that the server table of an agent file cannot hold.
 * `disabled` counts only when true: the target then leaves the server out and
 * reports nothing else about it. `headers` counts for a stdio server, `env`
 * for a remote one.
 */
export function getAgentMcpCapabilityWarnings(
  ast: Program,
  agents: readonly AgentMcpServers[],
  target: string,
  fields: readonly AgentMcpField[]
): FormatterWarning[] {
  const location = ast.blocks.find((block) => block.name === 'agents')?.loc;

  return agents.flatMap(({ agentName, servers, omitted = [], ...access }) => [
    ...(access.dropped ?? []).map((dropped) => describeDroppedTools(agentName, dropped, location)),
    ...(access.shared ?? []).map(({ server, other, byPrefix }) =>
      agentCompatibilityWarning(
        `Agent "${agentName}": denying MCP server "${server}" also denies "${other}", because ${
          byPrefix
            ? `the tool names of "${other}" start like those of "${server}"`
            : `target "${target}" writes both names alike in tool names`
        }.`,
        'Rename one of the servers.',
        location
      )
    ),
    ...(access.unclear ?? []).map(({ server, other, limited, tools }) =>
      agentCompatibilityWarning(
        `Agent "${agentName}": the agent does not get ${quoteToolNames(tools)}, because this can be a tool of MCP server "${server}" and of "${other}", and a limit of "${limited}" takes it.`,
        'Rename one of the servers.',
        location
      )
    ),
    ...(access.denied ?? []).map((server) =>
      describeDeniedServer(agentName, server, target, location)
    ),
    ...servers.flatMap((server) =>
      describeServerLoss(
        `Agent "${agentName}": MCP server "${server.name}"`,
        server,
        target,
        fields,
        location,
        IGNORED_DISABLED_SERVER
      )
    ),
    ...omitted.map(({ server, field, limit }) => {
      const prefix = `Agent "${agentName}": MCP server "${server}"`;
      if (limit !== undefined) return describeLimitLoss(prefix, target, limit, location);
      if (field !== undefined) {
        return agentCompatibilityWarning(
          `${prefix} field "${field}" is not supported by target "${target}" and will be omitted.`,
          MCP_SETTINGS_SUGGESTION,
          location
        );
      }
      return agentCompatibilityWarning(
        `${prefix} has no command or url and @mcpServers does not define it, so it will be omitted.`,
        'Add a command or url, or define the server in @mcpServers.',
        location
      );
    }),
  ]);
}

/** Timeouts of inline servers which are too short for the agent files of Claude. */
export function getAgentTimeoutWarnings(
  ast: Program,
  agents: readonly AgentMcpServers[]
): FormatterWarning[] {
  const location = ast.blocks.find((block) => block.name === 'agents')?.loc;
  return agents.flatMap(({ agentName, servers }) =>
    servers.flatMap((server) =>
      describeShortTimeout(`Agent "${agentName}": MCP server "${server.name}"`, server, location)
    )
  );
}

/** What the MCP file of a target loses of the servers in `@mcpServers`. */
export function getMcpFileCapabilityWarnings(
  servers: readonly McpServerDefinition[],
  target: string,
  fields: readonly AgentMcpField[],
  location: SourceLocation | undefined
): FormatterWarning[] {
  return servers
    .flatMap((server) =>
      describeServerLoss(
        `MCP server "${server.name}"`,
        server,
        target,
        fields,
        location,
        'The server is disabled.'
      )
    )
    .map((warning) => ({ ...warning, code: 'PS4002', ruleName: 'target-compatibility' }));
}

/** Targets whose agent files can take MCP servers. */
const AGENT_MCP_TARGETS: ReadonlySet<string> = new Set([
  'claude',
  'codex',
  'cursor',
  'factory',
  'github',
  'grok',
]);

/** Targets whose agents keep every MCP tool, whatever their entries say. */
const UNLIMITED_MCP_TARGETS: ReadonlySet<string> = new Set(['cursor', 'grok']);

/** Targets whose agent files list only the names of MCP servers. */
const NAMES_ONLY_MCP_TARGETS: ReadonlySet<string> = new Set(['cursor', 'factory']);

function describeIgnoredLimit(
  prefix: string,
  target: string,
  limits: string,
  location: SourceLocation
): FormatterWarning {
  return agentCompatibilityWarning(
    `${prefix} is limited with ${limits}, but target "${target}" cannot limit MCP tools per subagent. The agent gets every MCP tool of the session.`,
    'Limit the server in the MCP settings of the target.',
    location
  );
}

/** A limit of @mcpServers for a server which an entry only names. */
function describeDefinedLimit(
  prefix: string,
  target: string,
  limit: string,
  location: SourceLocation
): FormatterWarning {
  return agentCompatibilityWarning(
    `${prefix} is limited with "${limit}" in @mcpServers, which the agent file of target "${target}" does not apply.`,
    'Check that the MCP settings of the target have this limit.',
    location
  );
}

/** What a file which only names servers loses of one entry. */
function describeNamedEntryLoss(
  prefix: string,
  { server, limits, otherKeys }: AgentMcpEntry,
  target: string,
  location: SourceLocation,
  defined: McpServerDefinition | undefined
): FormatterWarning[] {
  const own = writtenLimits(server ?? limits)[0];
  if (own !== undefined && !UNLIMITED_MCP_TARGETS.has(target)) {
    return [describeLimitLoss(prefix, target, own, location)];
  }
  const top = defined && !server ? writtenLimits(defined)[0] : undefined;
  const warnings: FormatterWarning[] = [];
  if (own !== undefined) {
    warnings.push(describeIgnoredLimit(prefix, target, nameLimits(own, top), location));
  } else if (top !== undefined && target !== 'factory') {
    // Factory applies the limits of its MCP file to droids
    warnings.push(describeDefinedLimit(prefix, target, top, location));
  }
  if (!NAMES_ONLY_MCP_TARGETS.has(target)) return warnings;
  if (server) {
    warnings.push(
      agentCompatibilityWarning(
        `${prefix} has an inline config, which target "${target}" cannot write. Only its name is written.`,
        'Define the server in @mcpServers and name it in the agent.',
        location
      )
    );
    return warnings;
  }
  return [
    ...warnings,
    ...otherKeys.map((field) =>
      agentCompatibilityWarning(
        `${prefix} field "${field}" is not supported by target "${target}" and will be omitted.`,
        MCP_SETTINGS_SUGGESTION,
        location
      )
    ),
  ];
}

function writtenLimits(limits: McpServerLimits): string[] {
  return limitKeys(limits).map((key) => writtenLimit(limits, key));
}

/** The limit of the entry and of the top-level server, each name written once. */
function nameLimits(own: string, top: string | undefined): string {
  if (own === top) return `"${own}" in the entry and in @mcpServers`;
  return top === undefined ? `"${own}"` : `"${own}" and "${top}" in @mcpServers`;
}

/**
 * Codex does not let an agent file override the MCP servers of the session. The
 * limits of @mcpServers are in the config of the session, so they do apply.
 */
function describeSessionServers(
  prefix: string,
  { server, limits, otherKeys }: AgentMcpEntry,
  location: SourceLocation
): FormatterWarning[] {
  const [limit] = writtenLimits(server ?? limits);
  const [changed] = otherKeys;
  if (!server && limit === undefined && changed === undefined) return [];
  const named = limit === undefined ? `changes "${changed}"` : `is limited with "${limit}"`;
  const what = server ? 'has its own config' : named;
  return [
    agentCompatibilityWarning(
      `${prefix} ${what}, which target "codex" does not apply from an agent file. The agent gets the MCP servers of the session.`,
      'Configure the server in the MCP settings of the Codex session.',
      location
    ),
  ];
}

function describeUnknownTransport(target: string): string {
  if (UNLIMITED_MCP_TARGETS.has(target)) {
    return 'its config is ignored. The agent gets every MCP tool.';
  }
  if (target === 'codex') return 'will be omitted. The agent gets the MCP servers of the session.';
  if (target === 'claude') {
    return 'will be omitted. The agent gets no tool of a server with this name.';
  }
  return 'will be omitted.';
}

function describeEntryLoss(
  agentName: string,
  entry: AgentMcpEntry,
  target: string,
  location: SourceLocation,
  defined: McpServerDefinition | undefined
): FormatterWarning[] {
  const prefix = `Agent "${agentName}": MCP server "${entry.name}"`;
  if (entry.unknownTransport !== undefined) {
    const transport = entry.unknownTransport
      ? `the unknown transport "${entry.unknownTransport}"`
      : 'an unknown transport';
    return [
      agentCompatibilityWarning(
        `${prefix} has ${transport} and ${describeUnknownTransport(target)}`,
        'Use "stdio", "http" or "sse".',
        location
      ),
    ];
  }
  if (target === 'codex') return describeSessionServers(prefix, entry, location);
  if (!NAMES_ONLY_MCP_TARGETS.has(target) && !UNLIMITED_MCP_TARGETS.has(target)) return [];
  return describeNamedEntryLoss(prefix, entry, target, location, defined);
}

function describeUnreadableEntries(
  agentName: string,
  mcpServers: Value | undefined,
  location: SourceLocation
): FormatterWarning[] {
  if (!isInlineServerMap(mcpServers)) return [];
  return Object.entries(plainValue(mcpServers) as Record<string, unknown>)
    .filter(([, config]) => isUnreadableMcpEntry(config))
    .map(([name]) =>
      agentCompatibilityWarning(
        `Agent "${agentName}": MCP server "${name}" has a value which is not true, false or a config. The value is ignored.`,
        'Use true, false or an object with the server config.',
        location
      )
    );
}

/**
 * The per-tool table of Codex, which only the own config of a Codex agent
 * writes.
 */
function describeToolTables(
  agentName: string,
  mcpServers: Value | undefined,
  target: string,
  location: SourceLocation
): FormatterWarning[] {
  if (!isInlineServerMap(mcpServers)) return [];
  const entries = plainValue(mcpServers) as Record<string, unknown>;
  return Object.entries(entries).flatMap(([name, config]) => {
    if (isUnreadableMcpEntry(config) || typeof config === 'boolean') return [];
    const { tools, command, url } = config as Record<string, unknown>;
    const isWritten = target === 'codex' && (command !== undefined || url !== undefined);
    if (isWritten || !isToolSettingsTable(tools)) return [];
    return [
      agentCompatibilityWarning(
        `Agent "${agentName}": MCP server "${name}": the "tools" table is not applied by target "${target}".`,
        'Set this in the MCP settings of the target.',
        location
      ),
    ];
  });
}

/** Tool lists of agent entries which cannot be read, so the entry allows no tool. */
function describeMalformedLists(
  agentName: string,
  mcpServers: Value | undefined,
  location: SourceLocation
): FormatterWarning[] {
  if (!isInlineServerMap(mcpServers)) return [];
  const entries = plainValue(mcpServers) as Record<string, unknown>;
  return Object.entries(entries).flatMap(([name, config]) => {
    if (isUnreadableMcpEntry(config) || typeof config === 'boolean') return [];
    return malformedToolLists(config as Record<string, Value>).map((field) =>
      agentCompatibilityWarning(
        `Agent "${agentName}": MCP server "${name}": "${field}" is not a list of tool names. It is read as a limit which allows no tool.`,
        'Write a list of tool names.',
        location
      )
    );
  });
}

function collectEntryMcpWarnings(
  entry: AgentBlockEntry,
  target: string,
  location: SourceLocation,
  servers: readonly McpServerDefinition[]
): FormatterWarning[] {
  if (!AGENT_MCP_TARGETS.has(target)) return [];
  const mcpServers = entry.fields['mcpServers'];
  return [
    ...describeUnreadableEntries(entry.name, mcpServers, location),
    ...describeMalformedLists(entry.name, mcpServers, location),
    ...describeToolTables(entry.name, mcpServers, target, location),
    ...parseAgentMcpEntries(mcpServers).flatMap((mcp) =>
      describeEntryLoss(
        entry.name,
        mcp,
        target,
        location,
        servers.find((server) => server.name === mcp.name)
      )
    ),
  ];
}

/**
 * Append agent compatibility warnings to a formatter output.
 */
export function appendAgentCapabilityWarnings(
  output: FormatterOutput,
  ast: Program,
  target: string,
  version: string,
  options?: AgentCapabilityWarningOptions
): FormatterOutput {
  const warnings = getAgentCapabilityWarnings(ast, target, version, options);
  if (warnings.length === 0) return output;
  return {
    ...output,
    warnings: [...(output.warnings ?? []), ...warnings],
  };
}
