import type { Block, ObjectContent, TextContent, Value, SourceLocation } from '@promptscript/core';

/**
 * Virtual source location used in synthesized AST nodes.
 *
 * Points to a synthetic file name, indicating the node was created
 * programmatically rather than parsed from real source. Prefer passing a
 * real file to the factory functions so findings on synthesized nodes stay
 * traceable; fall back to this only when no source file exists.
 *
 * @internal
 */
export const VIRTUAL_LOC: SourceLocation = {
  file: '<synthesized>',
  line: 1,
  column: 1,
  offset: 0,
};

/**
 * Build a location pointing at the start of a real source file.
 */
export function fileLoc(file: string): SourceLocation {
  return { file, line: 1, column: 1, offset: 0 };
}

/**
 * Location of `body`, the trimmed end of `source` a parser left after frontmatter and marker.
 * It has no offset: merged entries are sorted by offset, and offsets of different files do not
 * compare.
 */
export function bodyLoc(source: string, body: string, file: string): SourceLocation {
  const end = source.trimEnd();
  const lineBreaks = (text: string): number => text.split('\n').length - 1;
  const line = lineBreaks(end) - lineBreaks(body) + 1;
  // The line parser for invalid YAML normalizes CRLF, and a body that is indented as a whole
  // loses that indentation, so the body is not always verbatim.
  if (!end.endsWith(body)) return { file, line, column: 1 };
  const offset = end.length - body.length;
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  // Editors do not count a byte order mark as a column.
  const column = source.slice(lineStart, offset).replaceAll('\uFEFF', '').length + 1;
  return { file, line, column };
}

/**
 * Synthesize an ObjectContent node from a properties record.
 *
 * @param properties - Property values keyed by name
 * @param file - Optional source file for the loc; falls back to VIRTUAL_LOC
 *
 * @internal
 */
export function makeObjectContent(properties: Record<string, Value>, file?: string): ObjectContent {
  return {
    type: 'ObjectContent',
    properties,
    loc: file ? fileLoc(file) : VIRTUAL_LOC,
  };
}

/**
 * Synthesize a TextContent node.
 *
 * @param value - The text value
 * @param file - Optional file path for the loc; falls back to VIRTUAL_LOC
 *
 * @internal
 */
export function makeTextContent(value: string, file?: string, source?: string): TextContent {
  let loc = VIRTUAL_LOC;
  if (file) loc = source === undefined ? fileLoc(file) : bodyLoc(source, value, file);
  return { type: 'TextContent', value, loc };
}

/**
 * Synthesize a Block node.
 *
 * @param name - Block name
 * @param content - Block content
 * @param file - Optional source file for the loc; falls back to VIRTUAL_LOC
 *
 * @internal
 */
export function makeBlock(
  name: string,
  content: ObjectContent | TextContent,
  file?: string
): Block {
  return {
    type: 'Block',
    name,
    content,
    loc: file ? fileLoc(file) : VIRTUAL_LOC,
  };
}
