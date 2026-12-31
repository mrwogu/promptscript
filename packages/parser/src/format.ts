import type { ParseError } from '@promptscript/core';
import { parseCanonical } from './parse.js';
import { printProgram } from './printer.js';
import { programKey } from './program-key.js';
import { findSourceLoss } from './source-loss.js';

/**
 * Result of {@link formatSource}. A failure never carries a text, so a caller
 * cannot write an unsafe one by mistake.
 */
export type FormatResult =
  | { ok: true; formatted: string }
  | { ok: false; problem: 'syntax'; errors: ParseError[] }
  | { ok: false; problem: 'unparseable' | 'changed' }
  | { ok: false; problem: 'lossy'; message: string; line: number; column: number };

/**
 * Print a source in its canonical form, but only when the printed text parses to
 * the same program and holds everything that was written. A source with errors is
 * never formatted.
 *
 * @param source - PromptScript source code
 * @param filename - Filename for error reporting
 */
export function formatSource(source: string, filename?: string): FormatResult {
  const { ast, errors, comments } = parseCanonical(source, { filename });
  if (!ast || errors.length > 0) return { ok: false, problem: 'syntax', errors };

  // The byte order mark of the file stays.
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const formatted = bom + printProgram(ast, comments);
  if (formatted === source) return { ok: true, formatted };

  const reparsed = parseCanonical(formatted, { filename });
  if (reparsed.errors.length > 0) return { ok: false, problem: 'unparseable' };
  if (programKey(reparsed.ast) !== programKey(ast)) return { ok: false, problem: 'changed' };
  const loss = findSourceLoss(
    { text: source, comments },
    { text: formatted, comments: reparsed.comments }
  );
  if (loss) return { ok: false, problem: 'lossy', ...loss };
  return { ok: true, formatted };
}
