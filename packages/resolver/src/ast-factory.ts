import { TEXT_PARTS } from '@promptscript/core';
import type {
  Block,
  ObjectContent,
  SourceLocation,
  TextContent,
  TextEdit,
  Value,
} from '@promptscript/core';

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
  if (!end.endsWith(body)) return dedentedBodyLoc(end, body, { file, line, column: 1 });
  const offset = end.length - body.length;
  const lineStart = source.lastIndexOf('\n', offset - 1) + 1;
  // Editors do not count a byte order mark as a column.
  const column = source.slice(lineStart, offset).replaceAll('\uFEFF', '').length + 1;
  return { file, line, column };
}

/** A line without its white space, which is all that an indentation can change. */
function withoutSpace(line: string): string {
  // A line of white space alone is empty in the body
  return line.trimEnd() && line.replaceAll(/[ \t]/g, '');
}

/**
 * The edits between a written line and the line of a body, which starts at `at`: the
 * indentation, and the tabs behind list markers, which can be spaces in the body.
 */
function lineEdits(raw: string, own: string, at: number): TextEdit[] {
  const written = raw.trim() && raw.replace(/^[ \t]+/, '');
  const text = own.trim() && own.replace(/^[ \t]+/, '');
  const length = own.length - text.length;
  const sourceLength = raw.length - written.length;
  const edits: TextEdit[] = [];
  if (raw.slice(0, sourceLength) !== own.slice(0, length)) {
    edits.push({ at, length, sourceLength });
  }
  if (written === text) return edits;

  // Only the white space differs, so both lines have the same words between it
  const words = text.split(/([ \t]+)/);
  let place = at + length;
  for (const [index, source] of written.split(/([ \t]+)/).entries()) {
    const part = words[index] ?? '';
    if (part !== source)
      edits.push({ at: place, length: part.length, sourceLength: source.length });
    place += part.length;
  }
  return edits;
}

/**
 * `start`, with the written text of a body whose lines lost their indentation, so that a finding
 * gets the column of the file. It is `start` alone when the lines of the body are not those of
 * `source`.
 */
function dedentedBodyLoc(source: string, body: string, start: SourceLocation): SourceLocation {
  const written = source
    .replace(/^\uFEFF/, '')
    .split('\n')
    .slice(start.line - 1);
  // The body has no white space at its start and end, a no-break space neither. Editors do not
  // count a zero width one as a column.
  written[0] = (written[0] ?? '').replace(/^\s+/, (lead) =>
    ' '.repeat(lead.replaceAll('\uFEFF', '').length)
  );
  const lines = body.split('\n');
  const edits: TextEdit[] = [];
  let at = 0;
  let indented = false;
  for (const [index, line] of lines.entries()) {
    const own = line.replace(/\r$/, '');
    const raw = written[index]?.replace(/\r$/, '') ?? '';
    if (withoutSpace(raw) !== withoutSpace(own)) return start;
    const moved = lineEdits(raw, own, at);
    edits.push(...moved);
    indented ||= moved.length > 0;
    // A body which was read with other line ends lacks the carriage return
    const lost = (written[index]?.length ?? 0) - raw.length - (line.length - own.length);
    if (lost > 0) edits.push({ at: at + line.length, length: 0, sourceLength: lost });
    at += line.length + 1;
  }
  const first = edits[0];
  if (!first || !indented) return start;
  const loc = { ...start, column: first.at === 0 ? first.sourceLength + 1 : 1 };
  const part = { text: body, loc, from: { part: { text: written.join('\n'), loc: start }, edits } };
  return { ...loc, [TEXT_PARTS]: [part] };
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
