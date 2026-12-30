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

/** The YAML header of a Markdown file, or undefined when there is no valid one. */
export function parseFrontmatter(text: string): Frontmatter | undefined {
  const open = /^\uFEFF?---[ \t]*\r?\n/.exec(text);
  if (!open) return undefined;
  const start = open[0].length;
  const close = /^---[ \t]*$/m.exec(text.slice(start).replaceAll('\r', ' '));
  if (!close) return undefined;
  const end = start + close.index;
  const bodyStart = end + /^---[ \t]*(?:\r?\n)?/.exec(text.slice(end))![0].length;
  try {
    const fields: unknown = parseYaml(text.slice(start, end));
    return isTable(fields) ? { fields, start, end, bodyStart } : undefined;
  } catch {
    return undefined;
  }
}

/** A Markdown file with these fields as its header, or without one when there are none. */
export function withFrontmatter(fields: Table, body: string): string {
  if (Object.keys(fields).length === 0) return body;
  return `---\n${stringifyYaml(fields, { lineWidth: 0 })}---\n${body}`;
}
