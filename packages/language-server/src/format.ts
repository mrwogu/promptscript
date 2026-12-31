import { formatSource, type FormatResult } from '@promptscript/parser';
import type { TextEdit } from 'vscode-languageserver';
import { splitLines } from './range.js';

const withoutCarriageReturns = (text: string): string => text.replaceAll('\r\n', '\n');

export interface Formatting {
  edits: TextEdit[];
  /** Why a file without syntax errors was not formatted. */
  refusal?: string;
}

function refusalOf(result: Extract<FormatResult, { ok: false }>): string | undefined {
  // The diagnostics show the syntax errors
  if (result.problem === 'syntax') return undefined;
  if (result.problem === 'lossy') return result.message;
  return 'The formatted text would not mean the same as this one.';
}

/**
 * The edits which give the canonical form of a file, with the safety check of
 * `prs fmt`. A file which cannot be formatted safely gets no edit.
 */
export function formatEdits(text: string, fileName: string): Formatting {
  const result = formatSource(text, fileName);
  if (!result.ok) return { edits: [], refusal: refusalOf(result) };
  // The editor keeps the line endings of the document, so they are no change
  if (withoutCarriageReturns(result.formatted) === withoutCarriageReturns(text)) {
    return { edits: [] };
  }

  const lines = splitLines(text);
  const end = { line: lines.length - 1, character: lines.at(-1)!.length };
  return {
    edits: [{ range: { start: { line: 0, character: 0 }, end }, newText: result.formatted }],
  };
}
