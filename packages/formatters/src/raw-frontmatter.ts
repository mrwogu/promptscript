import { isMap, parseDocument } from 'yaml';

/** A line with `...`, but not a key such as `...custom:`. A comment after it stays. */
const END_MARKER = /^\.\.\.(?=\s|$)[ \t]*/m;

/**
 * The frontmatter of a `SKILL.md` with one field per line and no end marker.
 * Formatters read and add lines, which a `{ }` mapping or a `...` does not allow.
 * Any other frontmatter stays as written.
 */
export function blockFrontmatter(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = END_MARKER.test(raw) ? raw.replace(END_MARKER, '').trimEnd() : raw;
  const doc = parseDocument(text, { intAsBigInt: true, logLevel: 'silent' });
  const { contents } = doc;
  if (doc.errors.length > 0 || !isMap(contents) || !contents.flow) return text;
  if (contents.items.length === 0) {
    return [doc.commentBefore, contents.commentBefore, contents.comment, doc.comment]
      .filter((comment) => typeof comment === 'string')
      .map((comment) => comment.replace(/^/gm, '#'))
      .join('\n');
  }
  contents.flow = false;
  doc.directives.docStart = null;
  return doc.toString({ lineWidth: 0, directives: false }).trimEnd();
}
