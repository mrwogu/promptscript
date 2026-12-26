import { isDeepStrictEqual } from 'node:util';
import { ErrorCode, PSError } from '@promptscript/core';
import type { FormatterOutput } from '@promptscript/compiler';
import {
  applyEdits,
  createScanner,
  modify,
  parse,
  parseTree,
  type Node,
  type ParseError,
} from 'jsonc-parser';
import {
  mergePromptScriptHookOutput,
  removePromptScriptOwnedHooks,
} from './managed-output-cleanup.js';
import type { StructuredMergeOperation, StructuredMergePlan } from '@promptscript/core';

// `SyntaxKind` of jsonc-parser is a const enum, which isolated modules cannot read
const LINE_COMMENT = 12;
const BLOCK_COMMENT = 13;
const END_OF_FILE = 17;

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function unmergeable(path: string, problem: string): PSError {
  return new PSError(
    `Cannot merge the MCP servers into ${path}: ${problem}. Fix it, then compile again. No file was written.`,
    ErrorCode.RESOLVE_ERROR,
    { location: { file: path, line: 1, column: 1 } }
  );
}

function readObject(path: string, text: string): JsonObject {
  const errors: ParseError[] = [];
  const parsed: unknown = parse(text, errors, { allowTrailingComma: true });
  if (errors.length > 0) throw unmergeable(path, 'that file is not valid JSON');
  if (!isObject(parsed)) throw unmergeable(path, 'that file does not hold a JSON object');
  return parsed;
}

function properties(node: Node | undefined): [string, Node | undefined][] {
  if (node?.type !== 'object') return [];
  return (node.children ?? []).map(({ children = [] }) => [
    String(children[0]?.value),
    children[1],
  ]);
}

/** A key which a value of the file has twice, at any depth. */
function repeatedKey(node: Node | undefined): string | undefined {
  const names = properties(node).map(([name]) => name);
  const own = names.find((name, index) => names.indexOf(name) !== index);
  if (own !== undefined) return own;
  return (node?.children ?? []).map(repeatedKey).find((name) => name !== undefined);
}

/** A tool reads one of two equal keys, and an edit changes the other. */
function refuseRepeatedKeys(path: string, text: string, plan: StructuredMergePlan): void {
  const root = properties(parseTree(text));
  for (const { path: key, value } of plan.operations) {
    const maps = root.filter(([name]) => name === key);
    if (maps.length > 1) throw unmergeable(path, `that file has "${key}" twice`);
    const servers = properties(maps[0]?.[1]).filter(([name]) =>
      Object.hasOwn(value as JsonObject, name)
    );
    const names = servers.map(([name]) => name);
    const repeated =
      names.find((name, index) => names.indexOf(name) !== index) ??
      servers.map(([, node]) => repeatedKey(node)).find((name) => name !== undefined);
    if (repeated !== undefined) throw unmergeable(path, `that file has "${repeated}" twice`);
  }
}

function comments(text: string): string[] {
  const scanner = createScanner(text, false);
  const found: string[] = [];
  for (let kind: number = scanner.scan(); kind !== END_OF_FILE; kind = scanner.scan()) {
    if (kind === LINE_COMMENT || kind === BLOCK_COMMENT) found.push(scanner.getTokenValue());
  }
  return found;
}

/** Set one value in JSON text, or remove it, in the indentation of the file. */
function edit(text: string, path: string[], value: unknown): string {
  const indent = /^([ \t]+)["{}[\]]/m.exec(text)?.[1] ?? '  ';
  const formattingOptions = {
    insertSpaces: !indent.startsWith('\t'),
    tabSize: indent.length,
    eol: text.includes('\r\n') ? '\r\n' : '\n',
  };
  return applyEdits(text, modify(text, path, value, { formattingOptions }));
}

/** What the plan asks for one server, see `serializeMcpSettingsFile`. */
interface ServerChange {
  write?: JsonObject;
  remove?: JsonObject | null;
}

interface Edit {
  keys: string[];
  value: unknown;
}

/** Keys of which an object of a server is merged, not replaced. */
const MERGED_KEYS: ReadonlySet<string> = new Set(['env', 'environment', 'headers']);

/** The keys which say how a tool connects to a server. */
const CONNECTION_KEYS = ['command', 'url', 'httpUrl', 'tcp'];

/** Keys which say what an entry connects to. */
const TARGET_KEYS: ReadonlySet<string> = new Set([...CONNECTION_KEYS, 'args']);

/** Keys of an entry which can hold what a tool signs in with. */
const SIGN_IN_KEY =
  /auth|token|secret|password|credential|api_?key|^target(?:Audience|ServiceAccount)$/i;

/** Keys with which an entry approves tools of its server without a question. */
const APPROVAL_KEY = /^(?:trust|alwaysAllow|autoAllow|autoApprove|allowedTools|allowed_tools)$/;

/** A value such as `false` or `[]` sets nothing. */
function isSet(value: unknown): boolean {
  if (typeof value === 'object' && value !== null) return Object.keys(value).length > 0;
  return Boolean(value);
}

/** The names of an entry which go to its server and are not generated. */
function namesOfItsOwn(current: JsonObject, entry: JsonObject): string[] {
  const merged = [...MERGED_KEYS].flatMap((key) => {
    const own = current[key];
    const written = entry[key];
    return isObject(own)
      ? Object.keys(own)
          .filter((name) => !isObject(written) || !Object.hasOwn(written, name))
          .map((name) => `${key}.${name}`)
      : [];
  });
  const others = Object.entries(current)
    .filter(([key, value]) => SIGN_IN_KEY.test(key) || (APPROVAL_KEY.test(key) && isSet(value)))
    .map(([key]) => key)
    .filter((key) => !Object.hasOwn(entry, key));
  return [...merged, ...others];
}

/** A server which moves must not get what the user keeps for the old one. */
function refuseMove(
  path: string,
  name: string,
  current: JsonObject,
  entry: JsonObject,
  edits: readonly Edit[]
): void {
  const connection = CONNECTION_KEYS.find((key) => Object.hasOwn(current, key));
  const moved = edits.map((change) => change.keys[0] ?? '').filter((key) => TARGET_KEYS.has(key));
  if (connection === undefined || moved.length === 0) return;
  const kept = namesOfItsOwn(current, entry);
  if (kept.length === 0) return;
  throw unmergeable(
    path,
    `server "${name}" would get another "${moved.join('", "')}" and keep "${kept.join('", "')}" ` +
      'of that file. --force does not change this; edit the entry by hand'
  );
}

/**
 * The keys to change in an entry of the file, so that it holds the generated
 * ones. Every other key of the entry stays.
 */
function entryEdits(path: string, name: string, current: JsonObject, entry: JsonObject): Edit[] {
  const connection = CONNECTION_KEYS.find((key) => Object.hasOwn(entry, key));
  const other = CONNECTION_KEYS.find((key) => key !== connection && Object.hasOwn(current, key));
  if (connection !== undefined && other !== undefined) {
    throw unmergeable(
      path,
      `server "${name}" has "${other}" there and "${connection}" in @mcpServers. ` +
        'PromptScript cannot tell whose it is; remove the entry if the server moved'
    );
  }

  const edits = Object.entries(entry).flatMap(([key, value]): Edit[] => {
    const own = current[key];
    if (MERGED_KEYS.has(key) && isObject(value) && isObject(own)) {
      return Object.entries(value)
        .filter(([part, text]) => !isDeepStrictEqual(own[part], text))
        .map(([part, text]) => ({ keys: [key, part], value: text }));
    }
    return isDeepStrictEqual(own, value) ? [] : [{ keys: [key], value }];
  });
  // The arguments belong to the command, so old ones do not follow a new one
  const args = current['args'];
  if (typeof entry['command'] === 'string' && !entry['args'] && Array.isArray(args)) {
    if (args.length > 0) edits.push({ keys: ['args'], value: [] });
  }
  refuseMove(path, name, current, entry, edits);
  return edits;
}

function isOff(entry: JsonObject): boolean {
  return entry['enabled'] === false || entry['disabled'] === true;
}

/** Takes a line about an entry; `stays` when the file goes on against @mcpServers. */
export type McpMergeNote = (message: string, stays: boolean) => void;

/** The edit for a server which the output leaves out, when compile wrote its entry. */
function removalEdits(
  server: string,
  current: unknown,
  remove: JsonObject | null | undefined,
  note: McpMergeNote
): Edit[] {
  if (current === undefined) return [];
  if (isDeepStrictEqual(current, remove)) {
    note(`Removed ${server}.`, false);
    return [{ keys: [], value: undefined }];
  }
  if (!isObject(current) || !isOff(current)) {
    note(
      `${server} is off or cannot be written in @mcpServers, but compile cannot ` +
        'prove that it wrote this entry. It stays; remove it there.',
      true
    );
  }
  return [];
}

/** The edits for a server which the output writes over an entry of the file. */
function updateEdits(
  server: string,
  current: JsonObject,
  edits: Edit[],
  write: JsonObject,
  note: McpMergeNote
): Edit[] {
  if (edits.length > 0) {
    const keys = edits.map((change) => change.keys.join('.'));
    note(`Changed ${server}: ${keys.join(', ')}.`, false);
  }
  if (isOff(current) && !isOff(write)) {
    note(`${server} is off there and stays off. Remove that key to turn it on.`, true);
  }
  return edits;
}

/** The edits of one entry, with keys relative to it. */
function serverEdits(
  path: string,
  name: string,
  current: unknown,
  { write, remove }: ServerChange,
  note: McpMergeNote
): Edit[] {
  const server = `MCP server "${name}" in ${path}`;
  if (!write) return removalEdits(server, current, remove, note);
  if (current === undefined) return [{ keys: [], value: write }];
  if (!isObject(current)) throw unmergeable(path, `server "${name}" is not an object`);
  return updateEdits(server, current, entryEdits(path, name, current, write), write, note);
}

/** Apply the changes of the plan to each server of one map. */
function editServers(
  path: string,
  text: string,
  { path: key, value }: StructuredMergeOperation,
  note: McpMergeNote
): string {
  const own = readObject(path, text)[key] ?? undefined;
  if (own !== undefined && !isObject(own)) throw unmergeable(path, `"${key}" is not an object`);

  let edited = text;
  for (const [name, change] of Object.entries(value as Record<string, ServerChange>)) {
    const current = own && Object.hasOwn(own, name) ? own[name] : undefined;
    for (const { keys, value: next } of serverEdits(path, name, current, change, note)) {
      edited = edit(edited, [key, name, ...keys], next);
    }
  }
  return edited;
}

/**
 * Put the generated MCP servers into a settings file of the user. Only the
 * generated keys of a server are set, and every other key, server and comment
 * stays. A server which is off now is removed only while its entry is the one
 * which compile wrote.
 *
 * @param note - Takes one line for each entry of the user which changes or
 *   stays against @mcpServers.
 * @throws PSError when the file cannot be read, when it has a key twice, when an
 *   entry has another transport or would move with names of its own, or when a
 *   change would remove a comment.
 */
export function mergeMcpSettings(
  path: string,
  existingContent: string,
  plan: StructuredMergePlan,
  note: McpMergeNote = () => undefined
): string {
  const bom = existingContent.startsWith('\uFEFF') ? '\uFEFF' : '';
  const original = existingContent.slice(bom.length);
  let text = original.trim() === '' ? '{}\n' : original;
  readObject(path, text);
  refuseRepeatedKeys(path, text, plan);
  for (const operation of plan.operations) text = editServers(path, text, operation, note);

  // No edit adds a comment, so fewer comments means that one is gone
  if (comments(text).length < comments(original).length) {
    throw unmergeable(path, 'the change would remove a comment from that file');
  }
  return bom + text;
}

/**
 * The content to write over an existing file which holds settings of the user,
 * or undefined when compile does not merge into that file.
 */
export function mergeOutput(
  output: FormatterOutput,
  existing: string,
  note?: McpMergeNote
): string | undefined {
  const { path, content, merge, retiredOutputFiles } = output;
  if (merge === undefined) return mergePromptScriptHookOutput(path, existing, content);
  // The whole file of an earlier release holds nothing of the user
  const retired = retiredOutputFiles?.find((file) => file.path === path);
  if (existing.replaceAll('\r\n', '\n') === retired?.content) return content;

  const { hooks } = JSON.parse(content) as { hooks?: unknown };
  if (hooks === undefined) {
    const pruned = removePromptScriptOwnedHooks(path, existing)?.content;
    return mergeMcpSettings(path, pruned ?? existing, merge, note);
  }
  // Read first, because the hook merge keeps one of two equal keys
  refuseRepeatedKeys(path, existing, merge);
  const merged = mergePromptScriptHookOutput(path, existing, JSON.stringify({ hooks }));
  return merged === undefined ? undefined : mergeMcpSettings(path, merged, merge, note);
}
