import { EDITOR_CATALOGUE } from '@promptscript/core';
import {
  getCompletionContext,
  parseForEditor,
  type CompletionContext,
  type EditorParseResult,
  type OffsetRange,
} from '@promptscript/parser';
import { MarkupContent, MarkupKind, type Hover, type Position } from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { describe, fieldsOf } from './completion.js';
import { isBodyField, targetAround, type Target } from './navigation.js';
import { whoSetText, type WhoSet } from './who-set.js';

interface Word extends OffsetRange {
  readonly name: string;
}

/** A field name in quotes. Another string has no text to show. */
function quotedNameAt(
  source: string,
  { tokens, ranges }: EditorParseResult,
  offset: number
): Word | undefined {
  const token = tokens.find(({ start, end }) => start <= offset && offset < end);
  if (token?.type !== 'StringLiteral') return undefined;
  const { start, end } = token;
  const isName = [...ranges.values()].some(({ name }) => name?.start === start);
  return isName ? { start, end, name: source.slice(start + 1, end - 1) } : undefined;
}

function wordAt(source: string, offset: number): Word {
  let start = offset;
  while (start > 0 && /[\w-]/.test(source.charAt(start - 1))) start--;
  let end = offset;
  while (/[\w-]/.test(source.charAt(end))) end++;
  // The cursor can also stand on the "@"
  if (start === end && source.charAt(start) === '@') {
    start++;
    end++;
    while (/[\w-]/.test(source.charAt(end))) end++;
  }
  return { start, end, name: source.slice(start, end) };
}

function fieldText(word: string, ...context: Parameters<typeof fieldsOf>): string | undefined {
  const fields = fieldsOf(...context);
  const field = Object.hasOwn(fields, word) ? fields[word] : undefined;
  return field && `\`${word}: ${field.type}\`\n\n${field.description}`;
}

/**
 * The text of a field of an agent. The context knows neither an agent without "agents." nor a name
 * with dots, but only it knows a field which has no value yet.
 */
function agentFieldText(
  { start, name }: Word,
  result: EditorParseResult,
  context: CompletionContext,
  { parts, agentPath }: Target
): string | undefined {
  const scope = parts.length === 1 ? 'block' : 'entry';
  const isUnfinished = context.kind === 'field' && context.scope === scope;
  const isField = isUnfinished || isBodyField(result, start);
  return isField && agentPath?.length === 1
    ? fieldText(name, { kind: 'field', block: 'agents', scope: 'entry' })
    : undefined;
}

/** The text of the catalogue for a word. */
function textOf(source: string, result: EditorParseResult, word: Word) {
  const { start, name } = word;
  const context = getCompletionContext(source, start);
  if (context.kind === 'path') return undefined;
  // An own name can be the one of a block
  if ([...result.ranges.values()].some(({ alias }) => alias?.start === start)) return undefined;
  const target = targetAround(result, start);
  const isDirective = context.kind === 'directive';
  if (target?.isBehindAlias && !isDirective) return undefined;

  if (target?.agentPath && target.isInBody && !isDirective) {
    return agentFieldText(word, result, context, target);
  }
  if (context.kind === 'none') return undefined;
  if (context.kind === 'field') return fieldText(name, context);
  if (target?.agentPath && target.parts[0] !== 'agents' && !target.isInBody) return undefined;
  const directive = EDITOR_CATALOGUE.find((item) => item.name === name);
  return directive && describe(directive);
}

/** Adds the place which sets a value to the text of the catalogue, when there is one. */
export function withWhoSet(document: TextDocument, hover: Hover | null, found: WhoSet): Hover {
  const known = hover && MarkupContent.is(hover.contents) ? [hover.contents.value] : [];
  return {
    contents: {
      kind: MarkupKind.Markdown,
      value: [...known, whoSetText(found)].join('\n\n---\n\n'),
    },
    range: { start: document.positionAt(found.start), end: document.positionAt(found.end) },
  };
}

/** The short text of the directive, block or known field under the cursor. */
export function hoverAt(document: TextDocument, position: Position): Hover | null {
  const source = document.getText();
  const offset = document.offsetAt(position);
  const result = parseForEditor(source);
  const word = quotedNameAt(source, result, offset) ?? wordAt(source, offset);
  const value = textOf(source, result, word);
  if (value === undefined) return null;
  return {
    contents: { kind: MarkupKind.Markdown, value },
    range: { start: document.positionAt(word.start), end: document.positionAt(word.end) },
  };
}
