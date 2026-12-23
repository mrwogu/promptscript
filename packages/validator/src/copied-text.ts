import { TEXT_PARTS, type SourceLocation } from '@promptscript/core';

/**
 * The text a rule has to scan, or undefined when it does not scan this one.
 *
 * The frontmatter of a skill can hold copies of values which are held elsewhere
 * and scanned there. A copy of a skipped value is blanked, so offsets stay.
 *
 * @internal
 */
export function textToScan(
  text: string,
  loc: SourceLocation,
  isSkipped: (loc: SourceLocation) => boolean
): string | undefined {
  if (isSkipped(loc)) return undefined;
  let scanned = text;
  let from = 0;
  for (const part of loc[TEXT_PARTS] ?? []) {
    const start = text.indexOf(part.text, from);
    if (start < 0) continue;
    from = start + part.text.length;
    if (!part.copyOf?.some(isSkipped)) continue;
    scanned = scanned.slice(0, start) + part.text.replaceAll(/\S/g, ' ') + scanned.slice(from);
  }
  return scanned;
}
