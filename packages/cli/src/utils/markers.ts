/**
 * PromptScript generation marker utilities.
 *
 * Markers are added to compiled output files so the compiler can identify
 * files it previously generated.
 */

import type { FormatterOutput } from '@promptscript/compiler';
import { maskMarkerTimestamp, type MarkerMode } from '@promptscript/core';

export { stripPromptScriptMarkers as stripMarkers } from '@promptscript/core';

/** How an output is compared with the file on disk. */
export interface OutputComparison {
  /** Marker mode of the project */
  markers?: MarkerMode;
  /** True for a skill resource file, which is copied without a header */
  resource: boolean;
  /** Whether PromptScript owns the file on disk. Without it, line endings count. */
  isOwned?: () => boolean;
}

/** The text with LF instead of CRLF line endings. */
export const withLf = (text: string): string => text.replaceAll('\r\n', '\n');

/** Whether two text files are equal when CRLF line endings count as LF. */
export function differsInLineEndingsOnly(existing: string, planned: string): boolean {
  return !existing.includes('\0') && withLf(existing) === withLf(planned);
}

/**
 * Whether a file on disk is up to date. `compile` and `diff` share this rule.
 * Only the time in the generation header of a timestamp project is ignored:
 * resource files have no header, and `static` or `none` compare every byte.
 *
 * @param output - Planned output, which names the source and target of its header
 * @param existing - Content of the file on disk
 * @param planned - Content that compile would write
 * @param comparison - Marker mode and kind of the output
 */
export function isSameOutput(
  output: Pick<FormatterOutput, 'source' | 'target'>,
  existing: string,
  planned: string,
  { markers = 'timestamp', resource, isOwned }: OutputComparison
): boolean {
  if (existing === planned) return true;
  // A file of the user that differs only in line endings stays as it is, like an equal one.
  if (isOwned && differsInLineEndingsOnly(existing, planned) && !isOwned()) return true;
  if (resource || markers !== 'timestamp') return false;
  const { source, target } = output;
  const header = source && target ? { source, target } : undefined;
  return maskMarkerTimestamp(existing, header) === maskMarkerTimestamp(planned, header);
}
