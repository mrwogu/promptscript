const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;

/** The code fence that is still open after this line, or null. */
export function fenceAfter(line: string, open: string | null): string | null {
  const text = line.trim();
  if (open !== null) {
    const closes = text.startsWith(open) && text.replaceAll(open.charAt(0), '') === '';
    return closes ? null : open;
  }
  return OPENING_FENCE.exec(text.replace(LIST_MARKER, ''))?.[0] ?? null;
}
