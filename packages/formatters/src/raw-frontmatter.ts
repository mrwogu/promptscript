import { ONLY_FOR_FRONTMATTER_KEY } from '@promptscript/core';
import {
  isMap,
  isScalar,
  isSeq,
  parseDocument,
  stringify,
  visit,
  type Node,
  type Pair,
} from 'yaml';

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

/** The values of a frontmatter as a text which does not depend on how they are written. */
function valuesText(frontmatter: string): string {
  const doc = parseDocument(frontmatter, { intAsBigInt: true, logLevel: 'silent' });
  return stringify(doc.toJS() ?? {});
}

/** The text without its last line break, when no value needs it. The end of a `|+` text does. */
function withoutLastBreak(text: string): string {
  const cut = text.replace(/\r?\n$/, '');
  return valuesText(cut) === valuesText(text) ? cut : text;
}

/** The text without the lines from the key of a field to the end of its value. */
function cutField(text: string, { key, value }: Pair<Node, Node | null>): string {
  const start = key.range![0];
  const end = value?.range?.[2] ?? key.range![2];
  const lineStart = text.lastIndexOf('\n', start - 1) + 1;
  const isFirstOnLine = text.slice(lineStart, start).trim() === '';
  const head = text.slice(0, isFirstOnLine ? lineStart : start);
  const tail = text.slice(end);
  return tail === '' ? withoutLastBreak(head) : head + tail;
}

/**
 * The frontmatter of a skill file without its `only-for` field, which no target knows. The other
 * fields and comments stay as written. A form where the field can not be cut out, such as `? key`,
 * is written again from its values.
 */
export function withoutOnlyFor(frontmatter: string): string {
  const text = blockFrontmatter(frontmatter) ?? frontmatter;
  const doc = parseDocument(text, { intAsBigInt: true, logLevel: 'silent' });
  const { contents } = doc;
  if (doc.errors.length > 0 || !isMap<Node, Node | null>(contents)) return frontmatter;
  const field = contents.items.find(
    ({ key }) => isScalar(key) && key.value === ONLY_FOR_FRONTMATTER_KEY
  );
  if (!field) return frontmatter;
  contents.delete(ONLY_FOR_FRONTMATTER_KEY);
  const rest = stringify(doc.toJS());
  const cut = cutField(text, field);
  if (valuesText(cut) === rest) return cut;
  return contents.items.length === 0 ? '' : withoutLastBreak(rest);
}
