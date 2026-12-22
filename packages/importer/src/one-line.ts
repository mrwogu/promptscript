/**
 * Text for a `#` comment. A line break would end the comment, and the rest
 * would be read as PromptScript. File names and headings can hold one too.
 */
export function oneLine(text: string): string {
  return text.replaceAll(/[\s\p{Cc}]+/gu, ' ').trim();
}
