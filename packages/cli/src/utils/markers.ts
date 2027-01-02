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

const HTML_HEADER = /^<!-- PromptScript (\S+) \| source: (.+) \| target: (.+) - do not edit -->$/;
const YAML_HEADER = /^# promptscript-generated: (\S+) \| source: (.+) \| target: (.+)$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** The index of the generation header, at one of the places where compile puts it. */
function headerIndex(lines: readonly string[]): number {
  if (lines[0] === '---' && YAML_HEADER.test(lines[1] ?? '')) return 1;
  if (YAML_HEADER.test(lines[0] ?? '')) return 0;
  const index = lines[0]?.startsWith('# ') && lines[1] === '' ? 2 : 0;
  return HTML_HEADER.test(lines[index] ?? '') ? index : -1;
}

/**
 * Whether two files differ only in the source or target of their generation header
 * (and, in timestamp mode, its time). Builds which write the same file can leave
 * different headers behind.
 */
export function differsOnlyInMarkerProvenance(
  output: Pick<FormatterOutput, 'source' | 'target'>,
  existing: string,
  planned: string,
  markers: MarkerMode = 'timestamp'
): boolean {
  if (markers === 'none' || !output.source || !output.target) return false;
  if (existing.includes('\0') || planned.includes('\0')) return false;
  const oldLines = withLf(existing).split('\n');
  const newLines = withLf(planned).split('\n');
  const index = headerIndex(newLines);
  if (index < 0 || headerIndex(oldLines) !== index || oldLines.length !== newLines.length) {
    return false;
  }
  const plannedHeader = newLines[index] ?? '';
  const html = plannedHeader.startsWith('<!--');
  const pattern = html ? HTML_HEADER : YAML_HEADER;
  const before = pattern.exec(oldLines[index] ?? '');
  const after = pattern.exec(plannedHeader);
  if (!before || !after) return false;
  const fields =
    ' | source: ' +
    output.source +
    ' | target: ' +
    output.target +
    (html ? ' - do not edit -->' : '');
  if (
    plannedHeader !==
    (html ? '<!-- PromptScript ' : '# promptscript-generated: ') + after[1] + fields
  ) {
    return false;
  }
  const validStamp = (stamp: string): boolean =>
    markers === 'static' ? stamp === 'static' : TIMESTAMP.test(stamp);
  if (!validStamp(before[1] ?? '') || !validStamp(after[1] ?? '')) return false;
  return oldLines.every((line, i) => i === index || line === newLines[i]);
}
