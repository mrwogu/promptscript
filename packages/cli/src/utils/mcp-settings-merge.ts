import { isDeepStrictEqual } from 'node:util';
import { ErrorCode, PSError } from '@promptscript/core';
import type { FormatterOutput } from '@promptscript/compiler';
import { applyEdits, createScanner, modify, parse, type ParseError } from 'jsonc-parser';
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

function comments(text: string): string[] {
  const scanner = createScanner(text, false);
  const found: string[] = [];
  for (let kind: number = scanner.scan(); kind !== END_OF_FILE; kind = scanner.scan()) {
    if (kind === LINE_COMMENT || kind === BLOCK_COMMENT) found.push(scanner.getTokenValue());
  }
  return found;
}

/** Set one value in JSON text, or remove it, and leave the rest as written. */
function edit(text: string, path: string[], value: unknown): string {
  const formattingOptions = {
    insertSpaces: true,
    tabSize: 2,
    eol: text.includes('\r\n') ? '\r\n' : '\n',
  };
  return applyEdits(text, modify(text, path, value, { formattingOptions }));
}

/** Set each server of one key, or remove it where the plan has null. */
function editServers(
  path: string,
  text: string,
  { path: key, value }: StructuredMergeOperation
): string {
  const own = readObject(path, text)[key] ?? undefined;
  if (own !== undefined && !isObject(own)) throw unmergeable(path, `"${key}" is not an object`);

  let edited = text;
  for (const [name, entry] of Object.entries(value as JsonObject)) {
    const current = own && Object.hasOwn(own, name) ? own[name] : undefined;
    if (entry === null) {
      if (current !== undefined) edited = edit(edited, [key, name], undefined);
    } else if (!isDeepStrictEqual(current, entry)) {
      edited = edit(edited, [key, name], entry);
    }
  }
  return edited;
}

/**
 * Put the generated MCP servers into a settings file of the user. Other keys,
 * other servers and comments stay. A server which the plan names with null is
 * removed.
 *
 * @throws PSError when the file cannot be read, or when a change would remove
 *   one of its comments.
 */
export function mergeMcpSettings(
  path: string,
  existingContent: string,
  plan: StructuredMergePlan
): string {
  const bom = existingContent.startsWith('\uFEFF') ? '\uFEFF' : '';
  const original = existingContent.slice(bom.length);
  let text = original.trim() === '' ? '{}\n' : original;
  readObject(path, text);
  for (const operation of plan.operations) text = editServers(path, text, operation);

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
export function mergeOutput(output: FormatterOutput, existing: string): string | undefined {
  const { path, content, merge, retiredOutputFiles } = output;
  if (merge === undefined) return mergePromptScriptHookOutput(path, existing, content);
  // The whole file of an earlier release holds nothing of the user
  const retired = retiredOutputFiles?.find((file) => file.path === path);
  if (existing.replaceAll('\r\n', '\n') === retired?.content) return content;
  if ('hooks' in (JSON.parse(content) as object)) {
    return removeServers(mergePromptScriptHookOutput(path, existing, content), merge);
  }
  const pruned = removePromptScriptOwnedHooks(path, existing)?.content;
  return mergeMcpSettings(path, pruned ?? existing, merge);
}

function removeServers(merged: string | undefined, plan: StructuredMergePlan): string | undefined {
  if (merged === undefined) return undefined;
  return mergeMcpSettings('.gemini/settings.json', merged, {
    ...plan,
    operations: plan.operations.map(({ path, value }) => ({
      path,
      value: Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(([, entry]) => entry === null)
      ),
    })),
  });
}
