/**
 * One list entry. Continuation lines are indented by the marker width, so a
 * multi-line value stays inside its item. A fence after a label moves to its
 * own line, where it opens a code block.
 */
export function listItem(item: string, marker = '-'): string {
  const [first = '', ...rest] = item.split('\n');
  const labelled = /^(.*:) ((?:`{3,}|~{3,})[^`]*)$/.exec(first);
  const [head = first, ...fence] = labelled ? labelled.slice(1) : [first];
  const pad = ' '.repeat(marker.length + 1);
  const tail = [...fence, ...rest].map((line) => (line.trim() ? `${pad}${line}` : ''));
  return [`${marker} ${head}`, ...tail].join('\n');
}

/** A dash list of entries. */
export function bulletList(items: readonly string[]): string {
  return items.map((item) => listItem(item)).join('\n');
}
