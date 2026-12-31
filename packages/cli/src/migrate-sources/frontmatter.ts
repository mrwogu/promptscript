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

/** The header of a file which may have none. A broken one can hold a limit, so the file goes. */
export function readHeader(text: string, file: string, notes: string[]): Frontmatter | undefined {
  const header = parseFrontmatter(text);
  if (header) return header;
  if (/^\uFEFF?---[ \t]*\r?\n/.test(text)) {
    notes.push(`${file} was left out: its frontmatter is not valid.`);
    return undefined;
  }
  return { fields: {}, start: 0, end: 0, bodyStart: 0 };
}

/** A Markdown file with these fields as its header, or without one when there are none. */
export function withFrontmatter(fields: Table, body: string): string {
  if (Object.keys(fields).length === 0) return body;
  return `---\n${stringifyYaml(fields, { lineWidth: 0 })}---\n${body}`;
}
