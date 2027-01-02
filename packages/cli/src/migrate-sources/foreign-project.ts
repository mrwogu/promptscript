import { posix, resolve } from 'node:path';
import type { TargetEntry } from '@promptscript/core';
import { stripControlCharacters } from '../commands/release/git.js';
import { ConsoleOutput } from '../output/console.js';
import type { CliServices } from '../services.js';
import { parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import type { PlannedFile } from '../utils/write-plan.js';
import type { ForeignBlock } from './foreign-blocks.js';
import type { ToolPermissions } from './foreign-permissions.js';
import type { OldFile } from './old-files.js';
import {
  canCommandHaveSecret,
  canHaveSecret,
  entryValue,
  newVariable,
  variablesIn,
  withVariable,
} from './mcp-secrets.js';
import type { ProjectFacts } from './project-facts.js';

/** A project of another rules tool, as far as it can be read before the targets are known. */
export interface ForeignSource {
  /** Name of the tool, as shown to the user */
  toolName: string;
  /** Rule files, in the order in which the tool joins them */
  ruleFiles: string[];
  /** Whether the tool writes an instruction file, so that its text is not from the user */
  isOutput: (path: string, content: string) => boolean;
  /** Targets which the config of the tool names, empty when it names none */
  targets: TargetEntry[];
  /** Targets which the config turns off, so nobody but the user can bring them back */
  offTargets: string[];
  /** What is changed or left out, for the user to read */
  notes: string[];
  /** How those of the files which are rules reach only the targets which the tool gives them to */
  planRules(targets: readonly ParsedTarget[], files: readonly string[]): RulePlan;
  /**
   * Reads the rest for the targets which the project has after the migration. This list is the
   * only one to ask whether something is on for a tool.
   */
  read(targets: readonly string[], facts?: ProjectFacts): Promise<ForeignProject>;
}

export interface RulePlan {
  /** The rules which cannot be kept from a target which must not have them */
  leftOut: string[];
  /** The only targets of a rule, by its file. The others are for all targets. */
  onlyFor: Record<string, string[]>;
  notes: string[];
}

export const RULES_FOR_ALL: RulePlan = { leftOut: [], onlyFor: {}, notes: [] };

/** The lists by the full path of each file, as the importer wants them. */
export function byFullPath(onlyFor: RulePlan['onlyFor'], cwd: string): RulePlan['onlyFor'] {
  return Object.fromEntries(
    Object.entries(onlyFor).map(([file, list]) => [resolve(cwd, file), list])
  );
}

/** What the other project holds beside its rule files, for the targets of the migrated one. */
export interface ForeignProject {
  toolName: string;
  /** The folder with the sources, such as `.ruler` */
  folder: string;
  /** Targets of the other tool, and targets which need a setting to stay without something */
  targets: TargetEntry[];
  /** Rules for what the agent may do, for the claude target */
  permissions?: ToolPermissions;
  /** Copies of skills and agents, ready to write */
  files: PlannedFile[];
  /** Agents by name, with the targets which would give them more than the tool did */
  agentLimits: Record<string, string[]>;
  /** Whether a file has a list of targets, which counts only from a syntax version on */
  hasTargetLists: boolean;
  blocks: ForeignBlock[];
  /** Files with rules which the tool has written, and which a compile can leave there */
  oldFiles: OldFile[];
  /** What the tool writes for everybody who reads it: `AGENTS.md` or `.agents/skills` */
  sharedOutputs: SharedOutput[];
  /** What is changed or left out, for the user to read */
  notes: string[];
  steps: ForeignSteps;
}

/** What to do after the migration, beside the checks and the first compile. */
export interface ForeignSteps {
  /** Files to look at before something replaces them */
  ownText: string[];
  /** What else has to happen before the first compile */
  beforeCompile: string[];
  /** Whether only a compile with `--force` replaces the files of the tool */
  needsForce: boolean;
  afterCompile: string[];
  /** What to delete at the very end, none when nothing was read */
  sources?: string;
}

export type SharedOutput = 'AGENTS.md' | '.agents/skills';

export interface McpServer {
  transport: 'stdio' | 'http' | 'sse';
  command?: string[];
  url?: string;
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabledTools?: string[];
  disabledTools?: string[];
  enabled?: false;
  onlyFor?: string[];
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

/** An object drops a value which is set under this name. */
const RESERVED_NAME = '__proto__';

/** Copied names become folders, output paths and keys of an object. */
export function isSafeName(name: string): boolean {
  if (name === RESERVED_NAME) return false;
  return /^\w[\w. -]*$/.test(name) && !name.includes('..');
}

export interface FileList {
  files: string[];
  links: string[];
}

/** A link can lead out of the project, so nothing of it is read. */
export function linkedProject(toolName: string, dir: string): ForeignSource {
  return {
    toolName,
    ruleFiles: [],
    isOutput: () => false,
    targets: [],
    offTargets: [],
    notes: [
      `${dir} is a symbolic link and was not followed. ` +
        'Put the real folder in its place and run the command again.',
    ],
    planRules: () => RULES_FOR_ALL,
    read: () =>
      Promise.resolve({
        toolName,
        folder: dir,
        targets: [],
        files: [],
        agentLimits: {},
        hasTargetLists: false,
        blocks: [],
        oldFiles: [],
        sharedOutputs: [],
        notes: [],
        steps: { ownText: [], beforeCompile: [], needsForce: false, afterCompile: [] },
      }),
  };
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

/** Stops at a settings file behind a link. It is not followed, and it can turn something off. */
export async function refuseLinks(paths: readonly string[], services: CliServices): Promise<void> {
  for (const path of paths) {
    const stat = await services.fs.lstat?.(path).catch(() => undefined);
    if (stat?.isSymbolicLink()) {
      throw new Error(
        `Nothing was written, because ${path} is a symbolic link. Put the file there.`
      );
    }
  }
}

/** The services, which also note each file that is read. */
export function watched(services: CliServices, read: Set<string>): CliServices {
  const readFile = ((path: string, ...rest: never[]) => {
    read.add(path);
    return services.fs.readFile(path, ...rest);
  }) as CliServices['fs']['readFile'];
  return { ...services, fs: { ...services.fs, readFile } };
}

/** Names the files of the other tool which nobody has read, apart from those in another message. */
export function unreadNotes(
  files: readonly string[],
  read: ReadonlySet<string>,
  notes: readonly string[]
): string[] {
  const text = notes.join(' ') + ' ';
  // Of a folder which was left out, such as a skill, only the folder has a name in the message
  const isNamed = (file: string): boolean => {
    const parts = file.split('/');
    return parts.some(
      (_part, index) =>
        index > 1 &&
        [',', '. ', ' ', ':'].some((end) =>
          text.includes(parts.slice(0, index + 1).join('/') + end)
        )
    );
  };
  const left = files.filter((file) => !read.has(file) && !isNamed(file));
  return left.length > 0 ? [`These files were not read: ${left.join(', ')}.`] : [];
}

/** A copy with the same bytes and the rights of its source. The user can read and edit it. */
export async function copyOf(
  from: string,
  to: string,
  services: CliServices
): Promise<PlannedFile> {
  const content = await services.fs.readFile(from);
  const stat = await services.fs.lstat?.(from);
  return { path: to, content, ...(stat ? { mode: (Number(stat.mode) & 0o777) | 0o600 } : {}) };
}

const SERVER_KEYS = new Set([
  'command',
  'args',
  'env',
  'url',
  'headers',
  'type',
  'transport',
  'enabled',
  'disabled',
  'enabledTools',
  'disabledTools',
]);

/** The tool lists and the switch, which every kind of server has. */
function limitsOf(source: Table): Partial<McpServer> {
  const { enabledTools, disabledTools } = source;
  const isOff = source['enabled'] === false || source['disabled'] === true;
  return {
    ...(Array.isArray(enabledTools) ? { enabledTools: enabledTools.map(String) } : {}),
    ...(Array.isArray(disabledTools) ? { disabledTools: disabledTools.map(String) } : {}),
    ...(isOff ? { enabled: false as const } : {}),
  };
}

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
    if (key === RESERVED_NAME) {
      notes.push(
        `MCP server "${server}": ${field} "${key}" was left out, this name cannot be used.`
      );
      continue;
    }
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

/** The command and its arguments, or nothing when there is no command. */
function commandLine({ command, args }: Table): string[] {
  const hasCommand = Array.isArray(command) || typeof command === 'string';
  const parts = hasCommand ? [command, args].flat() : [];
  return parts.filter((part) => part !== undefined).map(String);
}

/** Why a server has no place in `@mcpServers`, if it has none. */
function serverProblem(name: string, source: Table, file: string): string | undefined {
  if (!/^[\w.-]+$/.test(name)) return 'rename it with letters, digits, "-" and "."';
  if (name === RESERVED_NAME) return 'this name cannot be used, rename it';
  const { url, transport, type } = source;
  if (typeof url === 'string') {
    if ((transport ?? type) === 'ws') return 'PromptScript has no ws transport';
    return canHaveSecret(url) ? `its url in ${file} ${LITERAL_ADVICE}` : undefined;
  }
  const line = commandLine(source);
  if (line.length === 0) return 'it has no command and no url';
  return canCommandHaveSecret(line) ? `its command in ${file} ${LITERAL_ADVICE}` : undefined;
}

function hasValue(value: unknown): boolean {
  if (Array.isArray(value)) return value.length > 0;
  return isTable(value) ? Object.keys(value).length > 0 : value !== undefined && value !== null;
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
  const { url } = source;
  const field = typeof url === 'string' ? 'headers' : 'env';
  const problem = serverProblem(name, source, file);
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
  // A server with an address has no command, and one with a command no headers
  const unused = typeof url === 'string' ? ['command', 'args', 'env'] : ['headers'];
  const left = Object.keys(source).filter(
    (key) => !SERVER_KEYS.has(key) || (unused.includes(key) && hasValue(source[key]))
  );
  if (left.length > 0) {
    notes.push(`MCP server "${name}": these settings were not taken: ${left.join(', ')}.`);
  }
  const rest = {
    ...(Object.keys(entries).length > 0 ? { [field]: entries } : {}),
    ...limitsOf(source),
  };
  const isSse = (source['transport'] ?? source['type']) === 'sse';
  return typeof url === 'string'
    ? { transport: isSse ? 'sse' : 'http', url, ...rest }
    : { transport: 'stdio', command: commandLine(source), ...rest };
}

const ESCAPES: Record<string, string> = {
  '\\': String.raw`\\`,
  '"': String.raw`\"`,
  '\n': String.raw`\n`,
  '\r': String.raw`\r`,
  '\t': String.raw`\t`,
};

/** A path as one word of a printed command. */
export function shellPath(path: string): string {
  if (/^[\w./@:+-]+$/.test(path)) return path;
  const text = path.replaceAll("'", String.raw`'\''`);
  return `'${text}'`;
}

export function quoted(text: string): string {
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

/** Variables which the servers and the files of the project read. */
export function usedVariables(servers: Table, { variables }: ProjectFacts): Set<string> {
  return new Set([...variablesIn(JSON.stringify(servers)), ...variables]);
}

export function targetNames(source: { targets: TargetEntry[] }): string[] {
  return parseTargetEntries(source.targets).map(({ name }) => name);
}

/** A path of a config as a compile writes it, so `AGENTS.md` for `./AGENTS.md`. */
export function plainPath(path: string): string {
  return posix.join(path.replaceAll('\\', '/'), '.');
}

/** Whether a file exists and is no link, which could lead out of the project. */
export async function isOwnFile(path: string, services: CliServices): Promise<boolean> {
  if (!services.fs.existsSync(path)) return false;
  return (await services.fs.lstat?.(path))?.isSymbolicLink() !== true;
}

/** What to do about the lines which the other tool has written to .gitignore. */
export async function ignoreSteps(
  toolName: string,
  marker: string,
  services: CliServices
): Promise<string[]> {
  const path = '.gitignore';
  if (!(await isOwnFile(path, services))) return [];
  if (!(await services.fs.readFile(path, 'utf-8')).includes(marker)) return [];
  return [
    `The ${toolName} block in .gitignore also hides the files which PromptScript writes. ` +
      'Remove it, unless you want them ignored.',
  ];
}

/** The prompt of an AI-assisted migration has only the rules. */
export function printRulesOnly({ toolName }: ForeignSource): void {
  ConsoleOutput.warn(
    `The prompt covers the rule files. Run "prs migrate --static" to take the skills, agents, ` +
      `MCP servers, hooks, permissions and targets of ${toolName} too.`
  );
}

/** The names in a warning are of files which anybody can have made. */
export function printWarnings(warnings: readonly string[]): void {
  for (const warning of warnings) ConsoleOutput.warn(stripControlCharacters(warning));
}

/** The same for warnings with lines to copy. */
export function printWarningsWithLines(warnings: readonly string[]): void {
  for (const warning of warnings) {
    ConsoleOutput.warn(warning.split('\n').map(stripControlCharacters).join('\n'));
  }
}

export function printForeignNotes({ notes }: { notes: string[] }): void {
  printWarnings(notes);
}

/** An entry file and the path with which it imports the own text. */
export interface ImportPlace {
  use: string;
  entry: string;
}

const DEFAULT_PLACE = { use: './<name>/imported', entry: '.promptscript/project.prs' };

/** How to keep the own text of each file, also when there is more than one. */
export function saveOwnText(places: readonly ImportPlace[] = []): string {
  const [first = DEFAULT_PLACE, ...others] = places;
  const lines = [first, ...others].map(({ use, entry }) => `"@use ${use}" to ${entry}`);
  return (
    'For each such file run: prs import <file> --output .promptscript/<name>. Use a different ' +
    '<name> for each file, for example claude-md. Then add one line ' +
    (others.length > 0
      ? `for each <name> to each entry file which needs the text: ${lines.join(', and ')}.`
      : `"@use ${first.use}" for each <name> to ${first.entry}.`)
  );
}

export interface NextStepOptions {
  /** What to run when all texts are there */
  checks: readonly string[];
  /** Whether files of the tool were found, which only a compile with `--force` may replace */
  hasOldFiles: boolean;
  /** The command which compiles the project */
  compile?: string;
  /** The lines for an import with their entry files */
  places?: readonly ImportPlace[];
}

/**
 * The steps from the migration to the first compile and after it. Own text comes first, because a
 * check has to see it, and a revert or a compile can replace it. The sources go last.
 */
export function nextSteps(
  project: ForeignProject | undefined,
  { checks, hasOldFiles, compile = 'prs compile', places }: NextStepOptions
): string[] {
  if (!project?.steps.sources) return [...checks, `Run: ${compile}`];
  const { toolName, folder, steps } = project;
  return [
    // Always, because nobody knows all files which the tool can write
    `If you added your own text to a file that ${toolName} generated, save it now. ` +
      `${saveOwnText(places)} Open each imported.prs and delete the rules of ${toolName}, so that ` +
      `only your own text stays. The next steps can replace or delete the files of ${toolName}.`,
    ...steps.ownText,
    `Read the warnings above, if there are any. Move what you still need out of ${folder}/, for ` +
      'example a secret or an MCP server which was left out.',
    ...checks,
    ...steps.beforeCompile,
    // Without the flag a compile stops at a file which nobody has looked at
    `Run: ${compile}${steps.needsForce && hasOldFiles ? ' --force' : ''}`,
    ...steps.afterCompile,
    `Check the compiled files. Then delete ${steps.sources}.`,
  ];
}

export function printSteps(steps: readonly string[]): void {
  for (const [index, step] of steps.entries()) {
    ConsoleOutput.muted(`${index + 1}. ${stripControlCharacters(step)}`);
  }
}
