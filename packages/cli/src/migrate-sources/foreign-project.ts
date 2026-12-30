import type { TargetEntry } from '@promptscript/core';
import { ConsoleOutput } from '../output/console.js';
import type { CliServices } from '../services.js';
import { parseTargetEntries } from '../utils/target-config.js';
import type { PlannedFile } from '../utils/write-plan.js';
import { MIGRATED_DIR, type ForeignBlock } from './foreign-blocks.js';
import {
  canHaveSecret,
  entryValue,
  newVariable,
  variablesIn,
  withVariable,
} from './mcp-secrets.js';

/** Output of the tool is not imported. Without being sure, the text stays and there is a warning. */
export type Origin = 'user' | 'tool' | 'unsure';

/** A project of another rules tool, as far as it can be read before the targets are known. */
export interface ForeignSource {
  /** Name of the tool, as shown to the user */
  toolName: string;
  /** Rule files, in the order in which the tool joins them */
  ruleFiles: string[];
  /** Who has written an instruction file */
  originOf: (content: string) => Origin;
  /** Targets which the config of the tool names, empty when it names none */
  targets: TargetEntry[];
  /** Targets which the config turns off, so nobody but the user can bring them back */
  offTargets: string[];
  /** What is changed or left out, for the user to read */
  notes: string[];
  /**
   * Reads the rest for the targets which the project has after the migration. This list is the
   * only one to ask whether something is on for a tool.
   */
  read(targets: readonly string[], entryPaths?: readonly string[]): Promise<ForeignProject>;
}

/** What the other project holds beside its rule files, for the targets of the migrated one. */
export interface ForeignProject {
  toolName: string;
  /** Targets of the other tool, and targets which need a setting to stay without something */
  targets: TargetEntry[];
  /** Copies of skills and agents, ready to write */
  files: PlannedFile[];
  /** Agents by name, with the targets which would give them more than the tool did */
  agentLimits: Record<string, string[]>;
  blocks: ForeignBlock[];
  /** What is changed or left out, for the user to read */
  notes: string[];
  /** What to do after the first compile */
  nextSteps: string[];
}

export interface McpServer {
  transport: 'stdio' | 'http' | 'sse';
  command?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: false;
}

export type Table = Record<string, unknown>;

export function isTable(value: unknown): value is Table {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function tableOf(value: unknown): Table {
  return isTable(value) ? value : {};
}

/**
 * Where a file is broken. The message of a parser is not used, because it can quote the source
 * and with it a secret.
 */
export function errorPlace(error: unknown): string {
  const { line, column } = tableOf(error);
  return typeof line === 'number' && typeof column === 'number'
    ? ` (line ${line}, column ${column})`
    : '';
}

/** What is left of a text without the given parts, each of them taken out once. */
export function withoutParts(text: string, parts: readonly string[]): string {
  const plain = (value: string): string => value.replaceAll('\r\n', '\n').trim();
  // A short part can be a piece of a longer one
  const sorted = parts.map(plain).sort((a, b) => b.length - a.length);
  // A function, because a string can have patterns such as `$&`
  return sorted.reduce((rest, part) => rest.replace(part, () => ''), plain(text)).trim();
}

/** Copied names become folders and output paths. */
export function isSafeName(name: string): boolean {
  return /^\w[\w. -]*$/.test(name) && !name.includes('..');
}

export interface FileList {
  files: string[];
  links: string[];
}

/** All files below a folder, sorted, with `/` in the paths. No links and nothing of Git. */
export async function listFiles(dir: string, services: CliServices): Promise<FileList> {
  const found: FileList = { files: [], links: [] };
  const entries = await services.fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git') continue;
    const path = `${dir}/${entry.name}`;
    if (entry.isSymbolicLink()) {
      found.links.push(path);
    } else if (entry.isDirectory()) {
      const below = await listFiles(path, services);
      found.files.push(...below.files);
      found.links.push(...below.links);
    } else if (entry.isFile()) {
      found.files.push(path);
    }
  }
  found.files.sort((a, b) => a.localeCompare(b));
  return found;
}

/** A copy with the same bytes. A script of a skill stays executable. */
export async function copyOf(
  from: string,
  to: string,
  services: CliServices
): Promise<PlannedFile> {
  const content = await services.fs.readFile(from);
  const stat = await services.fs.lstat?.(from);
  const isExecutable = stat !== undefined && (stat.mode & 0o111) !== 0;
  return { path: to, content, ...(isExecutable ? { mode: 0o755 } : {}) };
}

const SERVER_KEYS = new Set(['command', 'args', 'env', 'url', 'headers', 'type', 'enabled']);

/** What the servers of one project share. */
export interface ServerContext {
  /** Names of variables which are in use */
  variables: Set<string>;
  notes: string[];
}

const LITERAL_ADVICE =
  'can have a literal secret. Read it from a variable there and run the command again, or write ' +
  'the server into @mcpServers yourself';

/** `env` or `headers` with variables for literal secrets, or undefined when one has no form. */
function safeEntries(
  server: string,
  field: 'env' | 'headers',
  source: Table,
  { variables, notes }: ServerContext
): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  for (const [key, raw] of Object.entries(source)) {
    const text = String(raw);
    const kind = entryValue(key, text);
    if (kind === 'unsure') return undefined;
    result[key] = text;
    if (kind === 'plain') continue;
    const variable = newVariable(server, key, variables);
    result[key] = withVariable(text, variable);
    const scheme = result[key].startsWith('$') ? '' : ', without the word before it';
    notes.push(
      `MCP server "${server}": the literal value of ${field} "${key}" was not copied. ` +
        `Set the variable ${variable} to it${scheme}.`
    );
  }
  return result;
}

/** Why a server has no place in `@mcpServers`, if it has none. */
function serverProblem(
  name: string,
  file: string,
  line: string[],
  url: unknown
): string | undefined {
  if (!/^[\w.-]+$/.test(name)) return 'rename it with letters, digits, "-" and "."';
  if (typeof url === 'string') {
    return canHaveSecret(url) ? `its url in ${file} ${LITERAL_ADVICE}` : undefined;
  }
  if (line.length === 0) return 'it has no command and no url';
  // Together, because the name of a value can be the argument before it
  return canHaveSecret(line.join(' ')) ? `its command in ${file} ${LITERAL_ADVICE}` : undefined;
}

/** One server of `mcpServers` in the shape which most tools share. */
export function toMcpServer(
  name: string,
  raw: unknown,
  file: string,
  context: ServerContext
): McpServer | undefined {
  const { notes } = context;
  const source = tableOf(raw);
  const { command, args, url, type } = source;
  const line =
    command === undefined ? [] : [command, args].flat().filter((part) => part !== undefined);
  const field = typeof url === 'string' ? 'headers' : 'env';
  const problem = serverProblem(name, file, line.map(String), url);
  const own: string[] = [];
  const entries = problem
    ? {}
    : safeEntries(name, field, tableOf(source[field]), { ...context, notes: own });
  if (problem || !entries) {
    const reason = problem ?? `a value of its ${field} in ${file} ${LITERAL_ADVICE}`;
    notes.push(`MCP server "${name}" was left out: ${reason}.`);
    return undefined;
  }
  notes.push(...own);
  const left = Object.keys(source).filter((key) => !SERVER_KEYS.has(key));
  if (left.length > 0) {
    notes.push(`MCP server "${name}": these settings were not taken: ${left.join(', ')}.`);
  }
  const rest = {
    ...(Object.keys(entries).length > 0 ? { [field]: entries } : {}),
    ...(source['enabled'] === false ? { enabled: false as const } : {}),
  };
  return typeof url === 'string'
    ? { transport: type === 'sse' ? 'sse' : 'http', url, ...rest }
    : { transport: 'stdio', command: line.map(String), ...rest };
}

const ESCAPES: Record<string, string> = {
  '\\': String.raw`\\`,
  '"': String.raw`\"`,
  '\n': String.raw`\n`,
  '\r': String.raw`\r`,
  '\t': String.raw`\t`,
};

function quoted(text: string): string {
  return `"${text.replaceAll(/["\\\n\r\t]/g, (char) => ESCAPES[char]!)}"`;
}

function fieldLines(key: string, value: string | string[] | false | Table): string[] {
  if (value === false) return [`    ${key}: false`];
  if (typeof value === 'string') return [`    ${key}: ${quoted(value)}`];
  if (Array.isArray(value)) return [`    ${key}: [${value.map(quoted).join(', ')}]`];
  const entries = Object.entries(value).map(
    ([name, text]) => `      ${quoted(name)}: ${quoted(String(text))}`
  );
  return [`    ${key}: {`, ...entries, '    }'];
}

/** The servers as a `@mcpServers` block, or nothing when there are none. */
export function mcpServersBlock(servers: Record<string, McpServer>): ForeignBlock[] {
  const entries = Object.entries(servers).map(([name, server]) => {
    const fields = Object.entries(server).flatMap(([key, value]) => fieldLines(key, value));
    return [name, { lines: [`  ${quoted(name)}: {`, ...fields, '  }'] }];
  });
  if (entries.length === 0) return [];
  return [{ name: 'mcpServers', label: 'MCP server', entries: Object.fromEntries(entries) }];
}

/** All `.prs` files of the project. Other folders with a dot are tools and caches. */
async function programFiles(dir: string, services: CliServices): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await services.fs.readdir(dir, { withFileTypes: true })) {
    const path = dir === '.' ? entry.name : `${dir}/${entry.name}`;
    const isSkipped =
      entry.name === 'node_modules' ||
      path === MIGRATED_DIR ||
      (dir === '.' && entry.name.startsWith('.') && entry.name !== '.promptscript');
    if (entry.isDirectory() && !isSkipped) found.push(...(await programFiles(path, services)));
    if (entry.isFile() && entry.name.endsWith('.prs')) found.push(path);
  }
  return found;
}

/** Variables which the servers, the entries and the other `.prs` files of the project read. */
export async function usedVariables(
  servers: Table,
  entryPaths: readonly string[],
  services: CliServices
): Promise<Set<string>> {
  const entries = entryPaths.filter((path) => services.fs.existsSync(path));
  const names = new Set(variablesIn(JSON.stringify(servers)));
  for (const file of new Set([...entries, ...(await programFiles('.', services))])) {
    for (const name of variablesIn(await services.fs.readFile(file, 'utf-8'))) names.add(name);
  }
  return names;
}

export function targetNames(source: { targets: TargetEntry[] }): string[] {
  return parseTargetEntries(source.targets).map(({ name }) => name);
}

/** Whether a file exists and is no link, which could lead out of the project. */
export async function isOwnFile(path: string, services: CliServices): Promise<boolean> {
  if (!services.fs.existsSync(path)) return false;
  return (await services.fs.lstat?.(path))?.isSymbolicLink() !== true;
}

/** The prompt of an AI-assisted migration has only the rules. */
export function printRulesOnly({ toolName }: ForeignSource): void {
  ConsoleOutput.warn(
    `The prompt covers the rule files. Run "prs migrate --static" to take the skills, agents, ` +
      `MCP servers and targets of ${toolName} too.`
  );
}

export function printForeignNotes({ notes }: { notes: string[] }): void {
  for (const note of notes) ConsoleOutput.warn(note);
}

export function printForeignSteps(project: ForeignProject): void {
  ConsoleOutput.newline();
  for (const step of project.nextSteps) ConsoleOutput.info(step);
}
