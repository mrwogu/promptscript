import { isReferenceValue, type TargetEntry } from '@promptscript/core';
import { ConsoleOutput } from '../output/console.js';
import type { CliServices } from '../services.js';
import type { PlannedFile } from '../utils/write-plan.js';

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
  /** Copies of skills and agents, ready to write */
  files: PlannedFile[];
  mcpServers: Record<string, McpServer>;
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

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Copied names become folders and output paths. */
export function isSafeName(name: string): boolean {
  return /^\w[\w. -]*$/.test(name) && !name.includes('..');
}

export interface FileList {
  files: string[];
  links: string[];
}

/** All files below a folder, sorted, with `/` in the paths. Links are not followed. */
export async function listFiles(dir: string, services: CliServices): Promise<FileList> {
  const found: FileList = { files: [], links: [] };
  const entries = await services.fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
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

const SECRET_NAME = /token|secret|password|api[_-]?key|credential|private[_-]?key|authorization/i;
const SCHEME = /^(?:bearer|basic|token) /i;

function variableName(text: string): string {
  const name = text.replaceAll(/\W+/g, '_').toUpperCase();
  return /^\d/.test(name) ? `_${name}` : name;
}

/** Literal secrets do not go into a `.prs` file. The note names the variable, not the value. */
function withoutSecrets(
  server: string,
  field: 'env' | 'headers',
  values: Table,
  notes: string[]
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(values)) {
    const text = String(value);
    const isSecret = SECRET_NAME.test(key) && !/^\d{0,9}$/.test(text) && !isReferenceValue(text);
    if (!isSecret) {
      result[key] = text;
      continue;
    }
    const variable = variableName(field === 'env' ? key : `${server}_${key}`);
    const scheme = SCHEME.exec(text)?.[0] ?? '';
    result[key] = `${scheme}\${${variable}}`;
    const part = scheme ? `the part after "${scheme.trim()}"` : 'it';
    notes.push(
      `MCP server "${server}": the literal value of ${field} "${key}" was not copied. ` +
        `Set the variable ${variable} to ${part}.`
    );
  }
  return result;
}

const SERVER_KEYS = new Set(['command', 'args', 'env', 'url', 'headers', 'type', 'enabled']);

/** One server of `mcpServers` in the shape which most tools share. */
export function toMcpServer(name: string, raw: unknown, notes: string[]): McpServer | undefined {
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
      url,
      ...(Object.keys(headers).length > 0
        ? { headers: withoutSecrets(name, 'headers', headers, notes) }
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
    command: line.map(String),
    ...(Object.keys(env).length > 0 ? { env: withoutSecrets(name, 'env', env, notes) } : {}),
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

/** The program with the servers in an `@mcpServers` block at its end. */
export function withMcpServers(program: string, servers: Record<string, McpServer>): string {
  const names = Object.keys(servers);
  if (names.length === 0) return program;
  const lines = names.flatMap((name) => [
    `  ${quoted(name)}: {`,
    ...Object.entries(servers[name]!).flatMap(([key, value]) => fieldLines(key, value)),
    '  }',
  ]);
  return [program.trimEnd(), '', '@mcpServers {', ...lines, '}', ''].join('\n');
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
