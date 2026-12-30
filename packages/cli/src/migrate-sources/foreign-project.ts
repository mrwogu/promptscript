import type { TargetEntry } from '@promptscript/core';
import { ConsoleOutput } from '../output/console.js';
import type { CliServices } from '../services.js';
import type { PlannedFile } from '../utils/write-plan.js';
import { MIGRATED_DIR, type ForeignBlock } from './foreign-blocks.js';
import { variablesIn, type SecretVariables } from './mcp-secrets.js';

/** What a project of another rules tool holds beside its rule files. */
export interface ForeignProject {
  /** Name of the tool, as shown to the user */
  toolName: string;
  /** Rule files, in the order in which the tool joins them */
  ruleFiles: string[];
  /** Output files of the tool are no sources, so they are not imported */
  isGenerated: (content: string) => boolean;
  /** Targets which the config of the tool names, empty when it names none */
  targets: TargetEntry[];
  /** Targets which the config turns off. Their files on disk are only leftovers. */
  offTargets: string[];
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

/** One server of `mcpServers` in the shape which most tools share. */
export function toMcpServer(
  name: string,
  raw: unknown,
  notes: string[],
  secrets: SecretVariables
): McpServer | undefined {
  const source = tableOf(raw);
  const { command, args, url, type } = source;
  if (!/^[\w.-]+$/.test(name)) {
    notes.push(`MCP server "${name}" was left out: rename it with letters, digits, "-" and ".".`);
    return undefined;
  }
  const base = source['enabled'] === false ? { enabled: false as const } : {};
  const left = Object.keys(source).filter((key) => !SERVER_KEYS.has(key));
  if (left.length > 0) {
    notes.push(`MCP server "${name}": these settings were not taken: ${left.join(', ')}.`);
  }
  if (typeof url === 'string') {
    const headers = tableOf(source['headers']);
    return {
      transport: type === 'sse' ? 'sse' : 'http',
      url: secrets.url(name, url),
      ...(Object.keys(headers).length > 0
        ? { headers: secrets.entries(name, 'headers', headers) }
        : {}),
      ...base,
    };
  }
  const line = [command, args].flat().filter((part) => part !== undefined);
  if (command === undefined || line.length === 0) {
    notes.push(`MCP server "${name}" was left out: it has no command and no url.`);
    return undefined;
  }
  const env = tableOf(source['env']);
  return {
    transport: 'stdio',
    command: secrets.command(name, line.map(String)),
    ...(Object.keys(env).length > 0 ? { env: secrets.entries(name, 'env', env) } : {}),
    ...base,
  };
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

/** Variables which the `.prs` files of the project read, without those of a migration. */
export async function projectVariables(services: CliServices): Promise<Set<string>> {
  const dir = '.promptscript';
  const stat = services.fs.existsSync(dir) ? await services.fs.lstat?.(dir) : undefined;
  if (!stat?.isDirectory()) return new Set();
  const { files } = await listFiles(dir, services);
  const names = new Set<string>();
  for (const file of files) {
    if (!file.endsWith('.prs') || file.startsWith(`${MIGRATED_DIR}/`)) continue;
    for (const name of variablesIn(await services.fs.readFile(file, 'utf-8'))) names.add(name);
  }
  return names;
}

/** Whether a file exists and is no link, which could lead out of the project. */
export async function isOwnFile(path: string, services: CliServices): Promise<boolean> {
  if (!services.fs.existsSync(path)) return false;
  return (await services.fs.lstat?.(path))?.isSymbolicLink() !== true;
}

export function printForeignNotes(project: ForeignProject, strategy: 'static' | 'llm'): void {
  if (strategy === 'llm') {
    ConsoleOutput.warn(
      `The prompt covers the rule files. Run "prs migrate --static" to take the skills, agents, ` +
        `MCP servers and targets of ${project.toolName} too.`
    );
    return;
  }
  for (const note of project.notes) ConsoleOutput.warn(note);
}

export function printForeignSteps(project: ForeignProject): void {
  ConsoleOutput.newline();
  for (const step of project.nextSteps) ConsoleOutput.info(step);
}
