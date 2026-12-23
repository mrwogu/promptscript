import { TEXT_PARTS, type SourceLocation, type TextCopy } from '@promptscript/core';

/**
 * The text a rule has to scan, or undefined when it does not scan this one.
 *
 * A text in a skipped place can have parts of other files, for example the
 * frontmatter of an import with a field of the project. Only the parts which are
 * skipped themselves are blanked then, so offsets stay.
 *
 * The frontmatter of a skill can also repeat values which are held elsewhere and
 * scanned there. The repeated ranges of a skipped value are blanked. All other
 * text of such a part, such as the name of a new field, is scanned.
 *
 * @internal
 */
export function textToScan(
  text: string,
  loc: SourceLocation,
  isSkipped: (loc: SourceLocation) => boolean
): string | undefined {
  const isHeldBySkipped = isSkipped(loc);
  let scanned = isHeldBySkipped ? blank(text, 0, text.length) : text;
  let from = 0;
  // The ranges are certain only while the text is made of the parts alone
  let isCertain = true;
  for (const part of loc[TEXT_PARTS] ?? []) {
    const trimmed = part.text.trim();
    const start = trimmed === '' ? -1 : text.indexOf(trimmed, from);
    if (start < 0) {
      isCertain &&= trimmed === '';
      continue;
    }
    isCertain &&= text.slice(from, start).trim() === '';
    from = start + trimmed.length;
    if (isHeldBySkipped && (part.copies || !isSkipped(part.loc))) {
      scanned = scanned.slice(0, start) + trimmed + scanned.slice(from);
    }
    if (!isCertain) continue;
    const copies = part.copies?.filter((copy) => isSkipped(copy.loc)) ?? [];
    scanned = blankCopies(scanned, start - part.text.indexOf(trimmed), copies);
  }
  return isHeldBySkipped && scanned.trim() === '' ? undefined : scanned;
}

function blankCopies(text: string, partStart: number, copies: readonly TextCopy[]): string {
  let blanked = text;
  for (const { at, length } of copies) blanked = blank(blanked, partStart + at, length);
  return blanked;
}

/** Replace a range of a text with spaces, and keep its line breaks. */
function blank(text: string, start: number, length: number): string {
  const end = start + length;
  return text.slice(0, start) + text.slice(start, end).replaceAll(/\S/g, ' ') + text.slice(end);
}
