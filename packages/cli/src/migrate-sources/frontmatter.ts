import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { isTable, type Table } from './foreign-project.js';

export interface Frontmatter {
  fields: Table;
  /** Offsets of the YAML text between the two fences */
  start: number;
  end: number;
  /** Offset of the text after the closing fence */
  bodyStart: number;
}

/** The validator refuses a longer header too, and to read one takes very long */
const MAX_LENGTH = 64 * 1024;

/** The YAML header of a Markdown file, or undefined when there is no valid one. */
export function parseFrontmatter(text: string): Frontmatter | undefined {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(text);
  if (!open) return undefined;
  const start = open[0].length;
  const close = /^---[ \t]*$/m.exec(text.slice(start).replaceAll('\r', ' '));
  if (!close) return undefined;
  const end = start + close.index;
  const bodyStart = end + /^---[ \t]*(?:\r?\n)?/.exec(text.slice(end))![0].length;
  if (close.index > MAX_LENGTH) return undefined;
  try {
    // A warning of the parser would print the source, and with it a secret
    const fields: unknown = parseYaml(text.slice(start, end), { logLevel: 'error' });
    // Throws for an alias which holds itself
    JSON.stringify(fields);
    return isTable(fields) ? { fields, start, end, bodyStart } : undefined;
  } catch {
    return undefined;
  }
}

/** The fields of a Markdown file, and its text below them */
export interface MarkdownSource {
  fields: Table;
  body: string;
}

/** Without the mark at the start of a file and with one kind of line ends. */
export function plainText(text: string): string {
  return text.replace(/^\uFEFF/, '').replaceAll('\r\n', '\n');
}

const FENCE = /^---[ \t]*$/;

/**
 * The header and the text of a file which may have no header. Undefined when it has one which cannot
 * be read whole, because a limit can stand in it.
 */
export function readMarkdownSource(raw: string): MarkdownSource | undefined {
  const text = plainText(raw);
  const header = parseFrontmatter(text);
  if (header) return { fields: header.fields, body: plainText(text.slice(header.bodyStart)) };
  const lines = text.split('\n');
  if (!FENCE.test(lines[0]!)) return { fields: {}, body: text };
  const end = lines.findIndex((line, index) => index > 0 && FENCE.test(line));
  const isEmpty = end > 0 && lines.slice(1, end).every((line) => line.trim() === '');
  if (!isEmpty) return undefined;
  return { fields: {}, body: lines.slice(end + 1).join('\n') };
}

/** A Markdown file with these fields as its header, or without one when there are none. */
export function withFrontmatter(fields: Table, body: string): string {
  if (Object.keys(fields).length === 0) return body;
  return `---\n${stringifyYaml(fields, { lineWidth: 0 })}---\n${body}`;
}
