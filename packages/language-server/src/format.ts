import { formatSource, type FormatResult } from '@promptscript/parser';
import type { TextEdit } from 'vscode-languageserver';
import { splitLines } from './range.js';

const withoutCarriageReturns = (text: string): string => text.replaceAll('\r\n', '\n');

export interface Formatting {
  edits: TextEdit[];
  /** The file has syntax errors, so it was not formatted. */
  broken?: true;
  /** Why a file without syntax errors was not formatted. */
  refusal?: string;
}

// The diagnostics show the syntax errors, so they get no message. The refusal goes into a
// notification, so it has our own words only and no text of the file.
function refusalOf(
  result: Exclude<Extract<FormatResult, { ok: false }>, { problem: 'syntax' }>
): string {
  if (result.problem === 'lossy') {
    const at = `line ${result.line}, column ${result.column}`;
    return `Something at ${at} would get lost. Run prs fmt to see what it is.`;
  }
  return 'The formatted text would not mean the same as this one.';
}

/**
 * The edits which give the canonical form of a file, with the safety check of
 * `prs fmt`. A file which cannot be formatted safely gets no edit.
 */
export function formatEdits(text: string, fileName: string): Formatting {
  const result = formatSource(text, fileName);
  if (!result.ok) {
    return result.problem === 'syntax'
      ? { edits: [], broken: true }
      : { edits: [], refusal: refusalOf(result) };
  }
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
