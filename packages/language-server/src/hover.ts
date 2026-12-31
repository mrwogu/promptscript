import { EDITOR_CATALOGUE } from '@promptscript/core';
import { getCompletionContext } from '@promptscript/parser';
import { MarkupKind, type Hover, type Position } from 'vscode-languageserver';
import type { TextDocument } from 'vscode-languageserver-textdocument';
import { describe, fieldsOf } from './completion.js';

/** The text of the catalogue for the word which starts at `start`. */
function textOf(source: string, start: number, word: string): string | undefined {
  const context = getCompletionContext(source, start);
  switch (context.kind) {
    case 'directive':
    case 'block': {
      const directive = EDITOR_CATALOGUE.find(({ name }) => name === word);
      return directive && describe(directive);
    }
    case 'field': {
      const fields = fieldsOf(context);
      const field = Object.hasOwn(fields, word) ? fields[word] : undefined;
      return field && `\`${word}: ${field.type}\`\n\n${field.description}`;
    }
    default:
      return undefined;
  }
}

/** The short text of the directive, block or known field under the cursor. */
export function hoverAt(document: TextDocument, position: Position): Hover | null {
  const source = document.getText();
  const offset = document.offsetAt(position);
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
  const value = textOf(source, start, source.slice(start, end));
  if (value === undefined) return null;
  return {
    contents: { kind: MarkupKind.Markdown, value },
    range: { start: document.positionAt(start), end: document.positionAt(end) },
  };
}
