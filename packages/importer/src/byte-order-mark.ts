/** Remove the leading byte order marks of a text. Blank lines may stand before them. */
export function withoutByteOrderMark(text: string): string {
  return text.replace(/^([ \t\r\n]*)\uFEFF+/, '$1');
}
