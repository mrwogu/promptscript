import { TEXT_PARTS, type SourceLocation } from '@promptscript/core';

/**
 * The text a rule has to scan, or undefined when it does not scan this one.
 *
 * The frontmatter of a skill can repeat values which are held elsewhere and
 * scanned there. The repeated ranges of a skipped value are blanked, so offsets
 * stay. All other text, such as the name of a field, is scanned.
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
  let start = 0;
  for (const part of loc[TEXT_PARTS] ?? []) {
    // The ranges are certain only while the text is made of the parts alone
    if (!text.startsWith(part.text, start)) break;
    for (const { at, length, loc: held } of part.copies ?? []) {
      if (isSkipped(held)) scanned = blank(scanned, start + at, length);
    }
    start += part.text.length;
  }
  return scanned;
}

/** Replace a range of a text with spaces, and keep its line breaks. */
function blank(text: string, start: number, length: number): string {
  const end = start + length;
  return text.slice(0, start) + text.slice(start, end).replaceAll(/\S/g, ' ') + text.slice(end);
}
