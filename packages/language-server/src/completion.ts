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
  parse,
  type CompletionContext,
} from '@promptscript/parser';
import {
  CompletionItemKind,
  InsertTextFormat,
  MarkupKind,
  type CompletionItem,
  type Position,
} from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';

type FieldContext = Extract<CompletionContext, { kind: 'field' }>;

/** The place of the cursor in its line, and the word which a chosen entry replaces. */
interface Cursor {
  readonly text: string;
  readonly offset: number;
  /** Offset of the first character of the line. */
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly position: Position;
}

interface Word {
  readonly start: number;
  readonly end: number;
  /** The rest of the line behind the word. */
  readonly rest: string;
}

/** The text behind a word, from the next character which is not a space or in a comment. */
function significantAfter({ text }: Cursor, { end }: Word): string {
  let at = end;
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
  const after = significantAfter(cursor, word);
  if (!after || /^[,}\]@]/.test(after)) return false;
  const name = /^(?:[\w-]+|"[^"\n]*")/.exec(after)?.[0];
  return !name || !hasFieldSeparator(after.slice(name.length));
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

function itemOf(
  cursor: Cursor,
  { start, end }: Word,
  label: string,
  kind: CompletionItemKind,
  newText: string,
  documentation: string
): CompletionItem {
  const { line, character } = cursor.position;
  const columnOf = (offset: number): number => character - (cursor.offset - offset);
  return {
    label,
    kind,
    documentation: { kind: MarkupKind.Markdown, value: documentation },
    textEdit: {
      range: {
        start: { line, character: columnOf(start) },
        end: { line, character: columnOf(end) },
      },
      newText,
    },
  };
}

function describe({ description, reference }: EditorDirective): string {
  return `${description}\n\n[Language reference](${reference})`;
}

function directiveItems(
  cursor: Cursor,
  directives: readonly EditorDirective[],
  snippets: boolean
): CompletionItem[] {
  const typed = wordAt(cursor, /[\w-]/);
  const hasAt = cursor.text.charAt(typed.start - 1) === '@';
  const word = hasAt ? { ...typed, start: typed.start - 1 } : typed;
  // In front of other text only the name fits, the rest of a snippet would double it
  const whole = snippets && !word.rest.trim() && !significantAfter(cursor, word).startsWith('{');
  return directives.map((directive) => {
    const label = `@${directive.name}`;
    const newText = whole ? directive.snippet : label;
    return {
      ...itemOf(cursor, word, label, CompletionItemKind.Keyword, newText, describe(directive)),
      ...(whole && { insertTextFormat: InsertTextFormat.Snippet }),
      // Without the typed @ the client has to match the name
      ...(!hasAt && { filterText: directive.name }),
      ...(directive.minimumVersion !== '1.0.0' && {
        detail: `Syntax ${directive.minimumVersion} or later`,
      }),
    };
  });
}

function fieldsOf({ block, scope }: FieldContext): Readonly<Record<string, EditorField>> {
  const directive = EDITOR_CATALOGUE.find((item) => item.name === block);
  return (scope === 'entry' ? directive?.entryFields : directive?.fields) ?? {};
}

function fieldItems(cursor: Cursor, context: FieldContext, snippets: boolean): CompletionItem[] {
  const word = wordAt(cursor, /[\w-]/);
  // The colon can stand on a later line
  const separator = hasFieldSeparator(significantAfter(cursor, word)) ? '' : ': ';
  const fields = Object.entries(fieldsOf(context)).map(([name, field]) => ({
    ...itemOf(
      cursor,
      word,
      name,
      CompletionItemKind.Field,
      `${name}${separator}`,
      field.description
    ),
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

/** The values of a field which are a closed list, as they are written in a file. */
function valuesOf(context: FieldContext, name: string, field: EditorField): readonly string[] {
  const quoted = (values: readonly string[]): string[] => values.map((value) => `"${value}"`);
  if (field.type === 'boolean') return ['true', 'false'];
  if (context.block === 'meta' && name === 'syntax') return quoted(Object.keys(SYNTAX_VERSIONS));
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

function valueItems(cursor: Cursor): CompletionItem[] {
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
  return valuesOf(context, key.name, field).map((value) => ({
    ...itemOf(
      cursor,
      word,
      value,
      CompletionItemKind.EnumMember,
      `${space}${value}`,
      field.description
    ),
    filterText: cursor.text.slice(word.start, cursor.offset) ? value.replaceAll('"', '') : value,
  }));
}

/** The blocks of the file without the line of the cursor, which is not finished. */
function blocksOf({ text, lineStart, lineEnd }: Cursor): ReturnType<typeof parse>['ast'] {
  return parse(text.slice(0, lineStart) + text.slice(lineEnd), { tolerant: true }).ast;
}

/** Targets of `@extend` and `@override`: the blocks of the language and the own ones. */
function blockItems(cursor: Cursor): CompletionItem[] {
  const word = wordAt(cursor, /[\w-]/);
  const known: ReadonlySet<string> = new Set(BLOCK_TYPES);
  const own = (blocksOf(cursor)?.blocks ?? [])
    .map(({ name }) => name)
    .filter((name) => !known.has(name));
  return [...BLOCK_TYPES, ...new Set(own)].map((name) => {
    const directive = EDITOR_CATALOGUE.find((item) => item.name === name);
    const documentation = directive ? describe(directive) : 'Block of this file.';
    return itemOf(cursor, word, name, CompletionItemKind.Module, name, documentation);
  });
}

/** Behind `@extend skills.`: the entries of this block in the same file. */
function entryItems(cursor: Cursor): CompletionItem[] {
  const word = wordAt(cursor, /[\w-]/);
  const head = cursor.text.slice(cursor.lineStart, word.start);
  const target = /^([ \t]*@(?:extend|override)[ \t]+)([\w-]+)\.$/.exec(head);
  if (!target) return [];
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
    // Another name cannot be written behind a dot
    .flatMap((entry) => (entry.type === 'FieldEntry' && /^[\w-]+$/.test(entry.name) ? [entry] : []))
    .map(({ name }) => name);
  return [...new Set(names)].map((name) =>
    itemOf(
      cursor,
      word,
      name,
      CompletionItemKind.Reference,
      name,
      `Entry of \`@${block}\` in this file.`
    )
  );
}

/**
 * What can be written at the position. It reads only the given document, so names of
 * other files are not offered.
 *
 * @param snippets - Whether the client can insert snippets
 */
export function completions(
  document: TextDocument,
  position: Position,
  snippets: boolean
): CompletionItem[] {
  const text = document.getText();
  const offset = document.offsetAt(position);
  const lineStart = document.offsetAt({ line: position.line, character: 0 });
  const next = text.indexOf('\n', lineStart);
  let lineEnd = next < 0 ? text.length : next;
  if (text.charAt(lineEnd - 1) === '\r') lineEnd--;
  const cursor: Cursor = { text, offset, lineStart, lineEnd, position };

  const context = getCompletionContext(text, offset);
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
