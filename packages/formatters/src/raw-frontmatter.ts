import type { Value } from '@promptscript/core';
import { isMap, isNode, isScalar, parseDocument, type Pair } from 'yaml';

/** The text without an end marker, so fields can follow it. */
function withoutEndMarker(raw: string): string {
  const lines = raw.split('\n');
  const end = lines.findIndex((line) => /^\.\.\.(?:\s|$)/.test(line));
  return end < 0 ? raw : lines.slice(0, end).join('\n');
}

/** A field of a `{ }` mapping as a field of a block, with the text of its value. */
function blockField(text: string, { key, value }: Pair): string | undefined {
  if (!isScalar(key) || !key.range) return undefined;
  const [start, end] = key.range;
  const name = `${text.slice(start, end)}:`;
  if (!isNode(value) || !value.range) return name;
  const written = text.slice(end, value.range[1]).replace(/^\s*:/, '').trim();
  // A value in several lines must be indented in a block
  return `${name} ${written.replace(/\n[ \t]*/g, '\n  ')}`.trimEnd();
}

/**
 * The frontmatter of a `SKILL.md` with each field on its own line. Formatters add and remove
 * lines, which one `{ }` mapping or an end marker does not allow. Other text stays as it is.
 */
export function blockFrontmatter(raw: string): string {
  const text = withoutEndMarker(raw);
  const { contents, errors } = parseDocument(text, { logLevel: 'silent' });
  if (errors.length > 0 || !isMap(contents) || !contents.flow) return text;
  const fields = contents.items.map((field) => blockField(text, field));
  return fields.includes(undefined) ? text : fields.join('\n');
}

/** The frontmatter which a skill has from its `SKILL.md`, ready for lines of a formatter. */
export function skillFrontmatter(skill: Record<string, Value>): string | undefined {
  const raw = skill['__rawFrontmatter'];
  return typeof raw === 'string' ? blockFrontmatter(raw) : undefined;
}
