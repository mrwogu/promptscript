import { isMap, isScalar, isSeq, parseDocument, visit } from 'yaml';

/** A line with `...`, but not a key such as `...custom:`. A comment after it stays. */
const END_MARKER = /^\.\.\.(?=\s|$)[ \t]*/m;

/** The last node in a YAML document when it is a block scalar (`|` or `>`). */
function trailingBlockScalar(node: unknown): { value: unknown } | undefined {
  let current = node;
  while (current !== null && typeof current === 'object') {
    if (isMap(current) && current.items.length > 0) {
      current = current.items[current.items.length - 1]?.value;
    } else if (isSeq(current) && current.items.length > 0) {
      current = current.items[current.items.length - 1];
    } else if (isScalar(current)) {
      return current.type === 'BLOCK_LITERAL' || current.type === 'BLOCK_FOLDED'
        ? current
        : undefined;
    } else {
      return undefined;
    }
  }
  return undefined;
}

/** Remove a YAML document-end marker without losing significant trailing newlines (e.g. `|+`). */
function stripEndMarker(raw: string): string {
  const match = END_MARKER.exec(raw);
  if (!match) return raw;
  const start = match.index;
  const end = start + match[0].length;
  // Keep any inline comment on the `...` line on its own line.
  if (raw[end] === '#') {
    return raw.slice(0, start) + raw.slice(end);
  }
  const before = raw.slice(0, start);
  const after = raw.slice(end).replace(/^\r?\n/, '');
  if (after.length > 0) {
    return before + after;
  }
  const trimmed = before.replace(/\r?\n$/, '');
  if (trimmed === before) return trimmed;
  const beforeDoc = parseDocument(before, { intAsBigInt: true, logLevel: 'silent' });
  const beforeScalar = trailingBlockScalar(beforeDoc.contents);
  if (beforeDoc.errors.length > 0 || !beforeScalar) return trimmed;
  const trimmedDoc = parseDocument(trimmed, { intAsBigInt: true, logLevel: 'silent' });
  const trimmedScalar = trailingBlockScalar(trimmedDoc.contents);
  return trimmedScalar?.value === beforeScalar.value ? trimmed : before;
}

/**
 * The frontmatter of a `SKILL.md` with one field per line and no end marker.
 * Formatters read and add lines, which a `{ }` mapping or a `...` does not allow.
 * Any other frontmatter stays as written.
 */
export function blockFrontmatter(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = stripEndMarker(raw);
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
  if (doc.directives.yaml.explicit && doc.directives.yaml.version === '1.1') {
    visit(doc, (_key, node) => {
      if (isScalar(node) && (node.type === 'PLAIN' || node.type === undefined)) {
        if (
          typeof node.value === 'boolean' ||
          typeof node.value === 'bigint' ||
          (typeof node.value === 'number' && Number.isFinite(node.value))
        ) {
          delete node.source;
          delete node.format;
        }
      }
    });
  }
  doc.directives.docStart = null;
  return doc.toString({ lineWidth: 0, directives: false }).trimEnd();
}
