import { parse as parseYaml } from 'yaml';
import { isTable, type Table } from './foreign-project.js';

export interface Frontmatter {
  fields: Table;
  /** Offsets of the YAML text between the two fences */
  start: number;
  end: number;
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
  if (close.index > MAX_LENGTH) return undefined;
  try {
    // A warning of the parser would print the source, and with it a secret
    const fields: unknown = parseYaml(text.slice(start, end), { logLevel: 'error' });
    // Throws for an alias which holds itself
    JSON.stringify(fields);
    return isTable(fields) ? { fields, start, end } : undefined;
  } catch {
    return undefined;
  }
}
