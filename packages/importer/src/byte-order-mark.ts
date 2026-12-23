/** Remove one byte order mark at the start of a text. Blank lines may stand before it. */
export function withoutByteOrderMark(text: string): string {
  return text.replace(/^([ \t\r\n]*)\uFEFF/, '$1');
}
