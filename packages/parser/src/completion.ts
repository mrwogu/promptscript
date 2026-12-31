import {
  BLOCK_TYPES,
  EDITOR_CATALOGUE,
  getCanonicalBlockName,
  MCP_TRANSPORTS,
  RISK_LEVELS,
  SYNTAX_VERSIONS,
  type EditorDirective,
  type EditorField,
} from '@promptscript/core';
import {
  getCompletionContext,
  hasFieldSeparator,
  type CompletionContext,
} from './completion-context.js';
import { tokenize } from './lexer/index.js';
import { At, Identifier, LBrace, RBrace } from './lexer/tokens.js';
import { parse } from './parse.js';

/**
 * One thing which can be written at a place, for any editor.
 *
 * @internal
 */
export interface CompletionEntry {
  readonly label: string;
  readonly kind: 'directive' | 'field' | 'value' | 'block' | 'entry';
  readonly insertText: string;
  /** Whether `insertText` has placeholders in the `${1:name}` form. */
  readonly isSnippet: boolean;
  /** Offsets of the word which is replaced, always on one line. */
  readonly start: number;
  readonly end: number;
  /** Markdown. */
  readonly documentation: string;
  /** Type of a field, or the syntax version which a directive needs. */
  readonly detail?: string;
  readonly filterText?: string;
  /** Set where fields stand in front of directives. */
  readonly sortText?: string;
}

type FieldContext = Extract<CompletionContext, { kind: 'field' }>;

/** The place of the cursor in its line, and the word which a chosen entry replaces. */
interface Cursor {
  readonly text: string;
  readonly offset: number;
  /** Offset of the first character of the line. */
  readonly lineStart: number;
  readonly lineEnd: number;
}

interface Word {
  readonly start: number;
  readonly end: number;
  /** The rest of the line behind the word. */
  readonly rest: string;
}

/** The text behind a word, from the next character which is not a space or in a comment. */
function significantAfter({ text }: Cursor, from: number): string {
  let at = from;
  while (at < text.length) {
    if (/\s/.test(text.charAt(at))) at++;
    else if (text.charAt(at) === '#') {
      const next = text.indexOf('\n', at);
      at = next < 0 ? text.length : next;
    } else break;
  }
  return text.slice(at);
}

/** Whether something is written as the value already. A next field or directive is not one. */
function hasValue(cursor: Cursor, word: Word): boolean {
  const after = significantAfter(cursor, word.end);
  // A registry path starts with an @ too
  if (/^@[\w.-]+\//.test(after)) return true;
  if (!after || /^[,}\]@]/.test(after)) return false;
  const name = /^(?:[\w-]+|"[^"\n]*")/.exec(after)?.[0];
  return !name || !hasFieldSeparator(after.slice(name.length));
}

/** Whether a name stands behind the empty place, so another one would double it. */
function hasNameBehind(cursor: Cursor, word: Word): boolean {
  return word.start === word.end && /^["\w]/.test(significantAfter(cursor, word.end));
}

/** Whether the word is in a `@use` behind its path, on the same line or behind `as`. */
function isInUse(cursor: Cursor, word: Word): boolean {
  const { tokens } = tokenize(cursor.text.slice(0, word.start));
  // The @ of the word itself is not a part of the @use
  if (tokens.at(-1)?.tokenType === At) tokens.pop();
  let at = tokens.length - 1;
  while (at >= 0 && tokens[at]!.tokenType !== At) at--;
  const statement = tokens.slice(at);
  const isPathDone = at >= 0 && statement[1]?.image === 'use' && statement.length > 2;
  if (!isPathDone || statement.some(({ tokenType }) => tokenType === RBrace)) return false;
  return statement.at(-1)!.image === 'as' || statement[0]!.startOffset >= cursor.lineStart;
}

/** Words which close the block around a place, when they start a line. */
const TOP_LEVEL: ReadonlySet<string> = new Set([
  ...BLOCK_TYPES,
  'meta',
  'inherit',
  'extend',
  'override',
]);

/** Whether the token which ends here is the name of a field. */
function isKey(cursor: Cursor, end: number): boolean {
  return hasFieldSeparator(significantAfter(cursor, end));
}

/** Whether the token is the @ of a block which closes the one before it. */
function startsBlock(tokens: ReturnType<typeof tokenize>['tokens'], index: number): boolean {
  const { tokenType, startColumn } = tokens[index]!;
  return tokenType === At && startColumn === 1 && TOP_LEVEL.has(tokens[index + 1]?.image ?? '');
}

/**
 * The names of the fields which the object around the word has, without the word itself. An empty
 * word in front of a quoted name is not that name.
 */
function fieldsAround(cursor: Cursor, word: Word): ReadonlySet<string> {
  const { tokens } = tokenize(cursor.text);
  const open: Set<string>[] = [];
  let around: Set<string> | undefined;
  for (const [index, { tokenType, startOffset, image }] of tokens.entries()) {
    if (startOffset >= word.start) around ??= open.at(-1);
    if (tokenType === LBrace) open.push(new Set());
    // The end of the own object ends the search, another object only closes
    else if (tokenType === RBrace && open.pop() === around && around) break;
    else if (startsBlock(tokens, index)) {
      if (around) break;
      open.length = 0;
    } else if (
      (startOffset !== word.start || word.start === word.end) &&
      isKey(cursor, startOffset + image.length)
    ) {
      open.at(-1)?.add(image.replace(/^["']|["']$/g, ''));
    }
  }
  return around ?? open.at(-1) ?? new Set();
}

/** Directives which can stand inside of a block. */
const IN_BLOCK: ReadonlySet<string> = new Set(['use', 'header']);

function wordAt({ text, offset, lineStart, lineEnd }: Cursor, character: RegExp): Word {
  let start = offset;
  while (start > lineStart && character.test(text.charAt(start - 1))) start--;
  let end = offset;
  while (end < lineEnd && character.test(text.charAt(end))) end++;
  return { start, end, rest: text.slice(end, lineEnd) };
}

function entryOf(
  { start, end }: Word,
  label: string,
  kind: CompletionEntry['kind'],
  insertText: string,
  documentation: string
): CompletionEntry {
  return { label, kind, insertText, isSnippet: false, start, end, documentation };
}

/**
 * The short text of a directive with a link to its reference.
 *
 * @internal
 */
export function describe({ description, reference }: EditorDirective): string {
  return `${description}\n\n[Language reference](${reference})`;
}

function directiveItems(
  cursor: Cursor,
  directives: readonly EditorDirective[],
  snippets: boolean
): CompletionEntry[] {
  const typed = wordAt(cursor, /[\w-]/);
  const hasAt = cursor.text.charAt(typed.start - 1) === '@';
  const word = hasAt ? { ...typed, start: typed.start - 1 } : typed;
  // Here the word is the name of a field
  if (hasFieldSeparator(significantAfter(cursor, word.end))) return [];
  // In front of other text only the name fits, the rest of a snippet would double it
  const whole = snippets && !word.rest.trim() && !hasValue(cursor, word);
  return directives.map((directive) => {
    const label = `@${directive.name}`;
    const newText = whole ? directive.snippet : label;
    return {
      ...entryOf(word, label, 'directive', newText, describe(directive)),
      isSnippet: whole,
      // Without the typed @ the client has to match the name
      ...(!hasAt && { filterText: directive.name }),
      ...(directive.minimumVersion !== '1.0.0' && {
        detail: `Syntax ${directive.minimumVersion} or later`,
      }),
    };
  });
}

/**
 * The known fields of a block or of an entry in it.
 *
 * @internal
 */
export function fieldsOf({ block, scope }: FieldContext): Readonly<Record<string, EditorField>> {
  const directive = EDITOR_CATALOGUE.find((item) => item.name === block);
  return (scope === 'entry' ? directive?.entryFields : directive?.fields) ?? {};
}

function fieldItems(cursor: Cursor, context: FieldContext, snippets: boolean): CompletionEntry[] {
  const word = wordAt(cursor, /[\w-]/);
  // The colon can stand on a later line
  const separator = hasFieldSeparator(significantAfter(cursor, word.end)) ? '' : ': ';
  const written = fieldsAround(cursor, word);
  const missing = Object.entries(fieldsOf(context)).filter(([name]) => !written.has(name));
  const fields = missing.map(([name, field]) => ({
    ...entryOf(word, name, 'field', `${name}${separator}`, field.description),
    detail: field.type,
    sortText: `0${name}`,
  }));
  const directives = directiveItems(
    cursor,
    EDITOR_CATALOGUE.filter(({ name }) => IN_BLOCK.has(name)),
    snippets
  ).map((item) => ({ ...item, sortText: `1${item.label}` }));
  return [...fields, ...directives];
}

/** Behind an indented `@` inside of a block only some directives make sense. */
function directivesAt(cursor: Cursor): readonly EditorDirective[] {
  const at = wordAt(cursor, /[\w-]/).start - 1;
  // At the start of a line it also begins the block behind one which is not closed yet
  const nested =
    at > cursor.lineStart && getCompletionContext(cursor.text, at).kind !== 'directive';
  return nested ? EDITOR_CATALOGUE.filter(({ name }) => IN_BLOCK.has(name)) : EDITOR_CATALOGUE;
}

// The catalogue lists the versions from the oldest one
const NEWEST_SYNTAX_FIRST = Object.keys(SYNTAX_VERSIONS).reverse();

/** The values of a field which are a closed list, as they are written in a file. */
function valuesOf(context: FieldContext, name: string, field: EditorField): readonly string[] {
  const quoted = (values: readonly string[]): string[] => values.map((value) => `"${value}"`);
  if (field.type === 'boolean') return ['true', 'false'];
  // Most files want the newest one
  if (context.block === 'meta' && name === 'syntax') return quoted(NEWEST_SYNTAX_FIRST);
  if (context.block === 'mcpServers' && name === 'transport') return quoted(MCP_TRANSPORTS);
  return name === 'risk' ? quoted(RISK_LEVELS) : [];
}

/** The name of the field in front of a value which starts at `start`, as in `name: `. */
function keyBefore(cursor: Cursor, start: number): { name: string; offset: number } | undefined {
  let head = cursor.text.slice(cursor.lineStart, start).trimEnd();
  if (!head.endsWith(':')) return undefined;
  head = head.slice(0, -1).trimEnd();
  if (head.endsWith('?') || head.endsWith('!')) head = head.slice(0, -1).trimEnd();
  let from = head.length;
  while (from > 0 && /[\w-]/.test(head.charAt(from - 1))) from--;
  return { name: head.slice(from), offset: cursor.lineStart + from };
}

function valueItems(cursor: Cursor): CompletionEntry[] {
  const word = wordAt(cursor, /[\w.-]/);
  const key = keyBefore(cursor, word.start);
  if (!key?.name || hasValue(cursor, word)) return [];
  // The place of the key tells the block, and that neither is in a text or a comment
  const context = getCompletionContext(cursor.text, key.offset);
  if (context.kind !== 'field') return [];
  const fields = fieldsOf(context);
  const field = Object.hasOwn(fields, key.name) ? fields[key.name] : undefined;
  if (!field) return [];
  const space = cursor.text.charAt(word.start - 1) === ':' ? ' ' : '';
  // Only these lists have an order which means something
  const isOrdered = (context.block === 'meta' && key.name === 'syntax') || key.name === 'risk';
  return valuesOf(context, key.name, field).map((value, index) => ({
    ...entryOf(word, value, 'value', `${space}${value}`, field.description),
    filterText: cursor.text.slice(word.start, cursor.offset) ? value.replaceAll('"', '') : value,
    // Editors sort by the label, which is not the order of the list
    ...(isOrdered && { sortText: String(index).padStart(2, '0') }),
  }));
}

/** The blocks of the file without the line of the cursor, which is not finished. */
function blocksOf({ text, lineStart, lineEnd }: Cursor): ReturnType<typeof parse>['ast'] {
  return parse(text.slice(0, lineStart) + text.slice(lineEnd), { tolerant: true }).ast;
}

/** Targets of `@extend` and `@override`: the blocks of the language and the own ones. */
function blockItems(cursor: Cursor): CompletionEntry[] {
  const word = wordAt(cursor, /[\w-]/);
  if (hasNameBehind(cursor, word)) return [];
  const known: ReadonlySet<string> = new Set(BLOCK_TYPES);
  const own = (blocksOf(cursor)?.blocks ?? [])
    .map(({ name }) => name)
    .filter((name) => !known.has(name));
  return [...BLOCK_TYPES, ...new Set(own)].map((name) => {
    const directive = EDITOR_CATALOGUE.find((item) => item.name === name);
    const documentation = directive ? describe(directive) : 'Block of this file.';
    return entryOf(word, name, 'block', name, documentation);
  });
}

/** Whether the lexer reads the name as one identifier, which a path is made of. */
function isPathName(name: string): boolean {
  const [token] = tokenize(name).tokens;
  return token?.tokenType === Identifier && token.image === name;
}

/** Behind `@extend skills.`: the entries of this block in the same file. */
function entryItems(cursor: Cursor): CompletionEntry[] {
  const word = wordAt(cursor, /[\w-]/);
  const head = cursor.text.slice(cursor.lineStart, word.start);
  const target = /^([ \t]*@(?:extend|override)[ \t]+)([\w-]+)\.$/.exec(head);
  if (!target || hasNameBehind(cursor, word)) return [];
  const [, directive, block] = target;
  const context = getCompletionContext(cursor.text, cursor.lineStart + directive!.length);
  if (context.kind !== 'block') return [];
  const ast = blocksOf(cursor);
  // Behind an alias stand the blocks of the other file, as the resolver reads it
  if (ast?.uses.some(({ alias }) => alias === block)) return [];
  const canonical = getCanonicalBlockName(block!);
  const names = (ast?.blocks ?? [])
    .filter(({ name }) => getCanonicalBlockName(name) === canonical)
    .flatMap(({ canonicalBody }) => canonicalBody?.entries ?? [])
    .flatMap((entry) => (entry.type === 'FieldEntry' ? [entry.name] : []))
    // Another name cannot be written behind a dot
    .filter(isPathName);
  return [...new Set(names)].map((name) =>
    entryOf(word, name, 'entry', name, `Entry of \`@${block}\` in this file.`)
  );
}

/** The first and the last offset of the line, without its line break. */
function lineAround(text: string, offset: number): [number, number] {
  let start = offset;
  while (start > 0 && !/[\r\n]/.test(text.charAt(start - 1))) start--;
  // A CR alone does not end the rest of the line, so no snippet is written in front of it
  const next = text.indexOf('\n', offset);
  let end = next < 0 ? text.length : next;
  if (text.charAt(end - 1) === '\r') end--;
  return [start, Math.max(end, offset)];
}

/**
 * What can be written at the offset, for the editors. It reads only the given source, so
 * names of other files are not offered.
 *
 * @param source - Text of the whole file
 * @param offset - Offset of the cursor, in UTF-16 code units
 * @param options.snippets - Whether the editor can insert snippets
 * @internal
 */
export function getCompletions(
  source: string,
  offset: number,
  { snippets }: { snippets: boolean }
): CompletionEntry[] {
  const text = source;
  // In front of an @ the cursor touches the directive, as behind it
  const step = text.charAt(offset) === '@' && !/[\w-]/.test(text.charAt(offset - 1)) ? 1 : 0;
  const [lineStart, lineEnd] = lineAround(text, offset);
  const cursor: Cursor = { text, offset: offset + step, lineStart, lineEnd };

  const context = getCompletionContext(text, cursor.offset);
  const names = context.kind === 'directive' || context.kind === 'field';
  if (names && isInUse(cursor, wordAt(cursor, /[\w-]/))) return [];
  switch (context.kind) {
    case 'directive':
      return directiveItems(cursor, directivesAt(cursor), snippets);
    case 'field':
      return fieldItems(cursor, context, snippets);
    case 'block':
      return blockItems(cursor);
    case 'none': {
      const values = valueItems(cursor);
      return values.length ? values : entryItems(cursor);
    }
    case 'path':
      // Files are not read here
      return [];
  }
}
