import type { RuleContext, ValidationRule } from '../types.js';
import {
  authoredFields,
  mergeToolLists,
  isParserNode,
  isTemplateExpression,
  isToolSettingsTable,
  MCP_TRANSPORTS,
  normalizeMcpServerConfig,
  plainValue,
  type SourceLocation,
  type Value,
} from '@promptscript/core';

/** Secret-bearing field names that must use env references, not plaintext. */
const SECRET_FIELD_PATTERNS = [
  /token/i,
  /secret/i,
  /password/i,
  /api[_-]?key/i,
  /credential/i,
  /private[_-]?key/i,
];

/** A count of tokens, such as `MAX_TOKENS: "4096"`, is no secret. */
function isTokenCount(key: string, value: string): boolean {
  if (!/tokens/i.test(key) || !/^\d{1,9}$/.test(value)) return false;
  if (/access|refresh|api|auth/i.test(key)) return false;
  const words = key.split(/[_-]|(?<=[a-z])(?=[A-Z])/);
  return words.some((word) => /^(?:max|min|limit|budget)$/i.test(word));
}

function isSecret(key: string, value: string): boolean {
  if (isTokenCount(key, value)) return false;
  return SECRET_FIELD_PATTERNS.some((pattern) => pattern.test(key));
}

const AUTHORIZATION_HEADER = /^(?:proxy-)?authorization$/i;
/**
 * A value which is a reference as a whole, also after a scheme word. A default,
 * as in `${NAME:-value}`, or any other text beside it is a literal.
 */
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
const VARIABLE_NAME = /^[A-Za-z_]\w*$/;
/** A flag whose value is the secret itself, not a file or a setting of it. */
const SECRET_FLAG = /^--[\w-]*(?:token|secret|password|api[_-]?key|private[_-]?key)$/i;

function isLiteral(value: Value | undefined): value is string {
  return typeof value === 'string' && value !== '' && !REFERENCE.test(value);
}

function literalProblem(what: string): ServerProblem {
  return {
    message: `${what} is a literal value, which is written into the output files`,
    suggestion: 'Use a variable reference, such as "${NAME}".',
    severity: 'warning',
  };
}

function literalHeaderProblems(headers: Value | undefined): ServerProblem[] {
  return Object.entries(asRecord(headers) ?? {})
    .filter(
      ([name, value]) =>
        isLiteral(value) && (AUTHORIZATION_HEADER.test(name) || isSecret(name, value))
    )
    .map(([name]) => literalProblem(`header "${name}"`));
}

/** `--token value` and `--token=value`. A path names a file which holds the value. */
function literalArgProblems(command: Value | undefined, args: Value | undefined): ServerProblem[] {
  const list = [command, args].flatMap((part) => (Array.isArray(part) ? part : []));
  return list.flatMap((part, index) => {
    if (typeof part !== 'string') return [];
    const [flag = '', ...rest] = part.split('=');
    const value = rest.length > 0 ? rest.join('=') : list[index + 1];
    const isValue = isLiteral(value) && !/^(?:[-/.~]|true$|false$)/.test(value);
    return SECRET_FLAG.test(flag) && isValue
      ? [literalProblem(`the value of argument "${flag}"`)]
      : [];
  });
}

/** Whether the outputs have the value as a string. They write a placeholder as `{{name}}`. */
function isWrittenAsString(value: Value): boolean {
  return typeof value === 'string' || isTemplateExpression(value);
}

function headerMessages(headers: Value | undefined): string[] {
  if (headers === undefined || headers === null) return [];
  // The outputs write the headers as they are, so a text with fields is no object here
  const fields = isParserNode(headers) ? undefined : authoredFields(headers);
  if (!fields) return ['headers must be an object with string values'];
  return Object.entries(fields)
    .filter(([, value]) => !isWrittenAsString(value))
    .map(([name]) => `header "${name}" must be a string`);
}

function toolMessages(name: string, tools: Value | undefined): string[] {
  if (tools === undefined || tools === null) return [];
  if (name === 'tools' && isToolSettingsTable(tools)) return [];
  if (!Array.isArray(tools)) return [`${name} must be a list of strings`];
  const isValid = tools.every(isWrittenAsString);
  return isValid ? [] : [`the names in ${name} must be strings`];
}

const TOOL_LIST_NAMES = [
  'enabledTools',
  'enabled_tools',
  'tools',
  'disabledTools',
  'disabled_tools',
];

function enabledMessages(enabled: Value | undefined): string[] {
  const isValid = enabled === undefined || typeof enabled === 'boolean';
  return isValid ? [] : ['enabled must be true or false'];
}

/** Checked on the config as written, because the normalized one has merged lists. */
function toolListProblems(server: Record<string, Value>): ServerProblem[] {
  return [
    ...TOOL_LIST_NAMES.flatMap((name) => toolMessages(name, server[name])).map((message) => ({
      message,
    })),
    ...enabledMessages(server['enabled']).map((message) => ({ message })),
    ...disjointListProblems(server),
  ];
}

interface ServerProblem {
  message: string;
  suggestion?: string;
  severity?: 'warning';
}

/** Allow lists which each name tools, but no tool in common, leave none. */
function disjointListProblems(server: Record<string, Value>): ServerProblem[] {
  const names = ['enabledTools', 'enabled_tools', 'tools'].filter((name) =>
    Array.isArray(server[name])
  );
  // An empty list and a name which is no string have their own finding or meaning
  const isComparable = names.every((name) => {
    const list = server[name] as Value[];
    return list.length > 0 && list.every(isWrittenAsString);
  });
  const allowLists = Object.fromEntries(names.map((name) => [name, server[name] as Value]));
  const shared = mergeToolLists(allowLists)['enabledTools'];
  if (names.length < 2 || !isComparable || !Array.isArray(shared) || shared.length > 0) return [];
  const lists = names.map((name) => `"${name}"`).join(' and ');
  return [
    {
      message: `${lists} have no tool in common, so no tool is allowed`,
      suggestion: 'Keep one allow list.',
      severity: 'warning',
    },
  ];
}

function transportProblems(transport: Value | undefined): ServerProblem[] {
  if (transport === undefined) return [{ message: 'missing required field "transport"' }];
  if (typeof transport !== 'string') return [{ message: 'transport must be a string' }];
  if (MCP_TRANSPORTS.includes(transport)) return [];
  return [
    {
      message: `invalid transport "${transport}"`,
      suggestion: `Valid transports: ${MCP_TRANSPORTS.join(', ')}`,
    },
  ];
}

function commandMessages(command: Value | undefined): string[] {
  if (command === undefined) return ['stdio transport requires "command" array'];
  if (typeof command === 'string') return ['command must be an array, not a shell string'];
  if (!Array.isArray(command) || command.length === 0) return ['command must be a non-empty array'];
  const isValid = command.every((arg) => typeof arg === 'string');
  return isValid ? [] : ['command arguments must be strings'];
}

function urlMessages(transport: string, url: Value | undefined): string[] {
  if (url === undefined) return [`${transport} transport requires "url"`];
  if (typeof url !== 'string') return ['url must be a string'];
  return /^https?:\/\//.test(url) ? [] : ['url must be http(s) scheme'];
}

/** An `env` value must be a `fromEnv` reference or a text which is no secret. */
function envMessages(env: Value | undefined): string[] {
  if (env === null || typeof env !== 'object' || Array.isArray(env)) return [];
  return Object.entries(env as Record<string, Value>).flatMap(([key, value]) => {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const reference = (value as Record<string, Value>)['fromEnv'];
      if (reference === undefined) return [`env "${key}" object must have "fromEnv" reference`];
      // The value is not printed, because it can be the secret itself
      const isName = typeof reference === 'string' && VARIABLE_NAME.test(reference);
      return isName ? [] : [`env "${key}": "fromEnv" must be the name of a variable`];
    }
    if (typeof value === 'boolean') return [];
    if (typeof value !== 'string' && typeof value !== 'number') {
      return [`env "${key}" must be a string`];
    }
    const isReference = typeof value === 'string' && REFERENCE.test(value);
    return !isReference && isSecret(key, String(value))
      ? [`env "${key}" appears to be a secret - use { fromEnv: "VAR_NAME" } instead`]
      : [];
  });
}

function argsMessages(args: Value | undefined): string[] {
  const isValid = args === undefined || (Array.isArray(args) && args.every(isWrittenAsString));
  return isValid ? [] : ['args must be a list of strings'];
}

function timeoutMessages(timeout: Value | undefined): string[] {
  const isValid = timeout === undefined || (typeof timeout === 'number' && timeout > 0);
  return isValid ? [] : ['timeoutMs must be a number above 0'];
}

/** What is wrong with a whole server config. */
function serverProblems(server: Record<string, Value>): ServerProblem[] {
  const transport = server['transport'];
  const messages = [
    ...(transport === 'stdio' ? commandMessages(server['command']) : []),
    ...(transport === 'http' || transport === 'sse' ? urlMessages(transport, server['url']) : []),
    ...headerMessages(server['headers']),
    ...envMessages(server['env']),
    ...timeoutMessages(server['timeoutMs']),
    ...argsMessages(server['args']),
  ];
  return [
    ...transportProblems(transport),
    ...messages.map((message) => ({ message })),
    ...literalHeaderProblems(server['headers']),
    ...literalArgProblems(server['command'], server['args']),
  ];
}

/**
 * An agent entry has a whole config, which the outputs infer the transport of,
 * or it limits a server which it names.
 */
function entryProblems(entry: Record<string, Value>): ServerProblem[] {
  const server = normalizeMcpServerConfig(entry);
  // The normalized config has one list already
  const own: ServerProblem[] = [
    ...toolListProblems(entry),
    ...argsMessages(entry['args']).map((message) => ({ message })),
  ];
  if (server['disabled'] !== undefined && typeof server['disabled'] !== 'boolean') {
    own.push({ message: 'disabled must be true or false' });
  }
  const { command, url } = server;
  if (command !== undefined || url !== undefined) {
    server['transport'] ??= command === undefined ? 'http' : 'stdio';
    return [...own, ...serverProblems(server)];
  }
  const messages = [
    ...headerMessages(server['headers']),
    ...envMessages(server['env']),
    ...timeoutMessages(server['timeoutMs']),
  ];
  return [
    ...own,
    ...messages.map((message) => ({ message })),
    ...literalHeaderProblems(server['headers']),
  ];
}

/** The `mcpServers` objects of an agent, its own and those of its targets. */
function agentServerMaps(agent: Value): Record<string, Value>[] {
  const fields = asRecord(agent);
  const targets = Object.values(asRecord(fields?.['targets']) ?? {});
  return [fields, ...targets.map(asRecord)]
    .map((source) => asRecord(source?.['mcpServers']))
    .filter((servers) => servers !== undefined);
}

function asRecord(value: Value | undefined): Record<string, Value> | undefined {
  const isRecord = typeof value === 'object' && value !== null && !Array.isArray(value);
  return isRecord ? (value as Record<string, Value>) : undefined;
}

function validateAgentServers(ctx: RuleContext): void {
  const block = ctx.ast.blocks.find((b) => b.name === 'agents');
  if (block?.content.type !== 'ObjectContent' && block?.content.type !== 'MixedContent') return;

  for (const [agentName, agent] of Object.entries(block.content.properties)) {
    for (const servers of agentServerMaps(plainValue(agent))) {
      reportEntries(ctx, agentName, servers, block.loc);
    }
  }
}

function reportEntries(
  ctx: RuleContext,
  agentName: string,
  servers: Record<string, Value>,
  location: SourceLocation
): void {
  for (const [serverName, value] of Object.entries(servers)) {
    const entry = asRecord(value);
    if (!entry || serverName.startsWith('__')) continue;
    for (const problem of entryProblems(entry)) {
      ctx.report({
        ...problem,
        message: `Agent "${agentName}": MCP server "${serverName}": ${problem.message}`,
        location,
        severity: problem.severity ?? 'error',
      });
    }
  }
}

/**
 * PS035: Valid MCP server definitions.
 *
 * Validates the @mcpServers block and the server configs of agents:
 * - Server names must be stable (non-empty, alphanumeric+hyphen)
 * - `transport` must be stdio, http, or sse
 * - stdio: `command` must be a non-empty string array (no shell strings)
 * - http/sse: `url` must be a valid http(s) URL
 * - `env` values must use `fromEnv` references, not plaintext secrets, and be
 *   text, a number or a boolean
 * - Warns for a literal value in an `Authorization` or key-like header, and
 *   after a flag such as `--token`
 * - `headers` values, `enabledTools` and `disabledTools` must be strings
 * - Warns when the allow lists of a server have no tool in common
 * - Rejects plaintext values in secret-bearing fields
 */
export const validMcpServers: ValidationRule = {
  id: 'PS035',
  name: 'valid-mcp-servers',
  description: 'MCP server definitions must match the portable schema',
  defaultSeverity: 'warning',
  validate: (ctx) => {
    validateAgentServers(ctx);
    const mcpBlock = ctx.ast.blocks.find((b) => b.name === 'mcpServers');
    if (!mcpBlock || mcpBlock.content.type !== 'ObjectContent') return;

    for (const [serverName, serverValue] of Object.entries(mcpBlock.content.properties)) {
      if (!serverName || !/^[a-zA-Z0-9._-]+$/.test(serverName)) {
        ctx.report({
          message: `MCP server name "${serverName}" must be alphanumeric with hyphens/dots only`,
          location: mcpBlock.loc,
          severity: 'error',
        });
        continue;
      }

      if (typeof serverValue !== 'object' || serverValue === null || Array.isArray(serverValue)) {
        ctx.report({
          message: `MCP server "${serverName}" must be an object`,
          location: mcpBlock.loc,
          severity: 'error',
        });
        continue;
      }

      const server = serverValue as Record<string, Value>;
      for (const problem of [...serverProblems(server), ...toolListProblems(server)]) {
        ctx.report({
          ...problem,
          message: `MCP server "${serverName}": ${problem.message}`,
          location: mcpBlock.loc,
          severity: problem.severity ?? 'error',
        });
      }
    }
  },
};
