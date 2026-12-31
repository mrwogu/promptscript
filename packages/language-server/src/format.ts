import { formatSource } from '@promptscript/parser';
import type { TextEdit } from 'vscode-languageserver';
import { splitLines } from './range.js';

const withoutCarriageReturns = (text: string): string => text.replaceAll('\r\n', '\n');

/**
 * The edits which give the canonical form of a file, with the safety check of
 * `prs fmt`. A file which cannot be formatted safely gets no edit.
 */
export function formatEdits(text: string, fileName: string): TextEdit[] {
  const result = formatSource(text, fileName);
  if (!result.ok) return [];
  // The editor keeps the line endings of the document, so they are no change
  if (withoutCarriageReturns(result.formatted) === withoutCarriageReturns(text)) return [];

  const lines = splitLines(text);
  const end = { line: lines.length - 1, character: lines.at(-1)!.length };
  return [{ range: { start: { line: 0, character: 0 }, end }, newText: result.formatted }];
}
