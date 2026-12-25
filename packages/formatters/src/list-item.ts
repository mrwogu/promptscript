import { createFenceTracker } from './code-fences.js';
import { ownLine } from './node-text.js';

/** Whether the text is a fence run with no backtick behind it. */
function isFenceLine(text: string): boolean {
  const run = /^(?:`{3,}|~{3,})/.exec(text)?.[0];
  return run !== undefined && !text.includes('`', run.length);
}

/** Split `Label: ```lang` into the label and the fence. */
function splitLabelledFence(line: string): [string, ...string[]] {
  for (let at = line.lastIndexOf(': '); at >= 0; at = line.lastIndexOf(': ', at - 1)) {
    const label = line.slice(0, at + 1);
    const fence = line.slice(at + 2);
    if (isFenceLine(fence) && !/[\r\u2028\u2029]/.test(label)) return [label, fence];
    if (at === 0) break;
  }
  return [line];
}

/**
 * One list entry. Continuation lines are indented by the marker width, so a
 * multi-line value stays inside its item. A fence after a label moves to its
 * own line, where it opens a code block. White space alone on a line is kept
 * in code only.
 */
export function listItem(item: string, marker = '-'): string {
  // An item whose first line is deeper starts below its marker
  const isDeeper = /^[ \t]/.test(item) && ownLine(item) !== undefined;
  const [first = '', ...rest] = (isDeeper ? `\n${item}` : item).split('\n');
  const [head, ...fence] = splitLabelledFence(first);
  const pad = ' '.repeat(marker.length + 1);
  const track = createFenceTracker();
  track(head);
  const tail = [...fence, ...rest].map((line) => {
    const isCode = track(line) === 'code';
    return line.trim() || (isCode && line) ? `${pad}${line}` : '';
  });
  return [head ? `${marker} ${head}` : marker, ...tail].join('\n');
}

/** A dash list of entries. */
export function bulletList(items: readonly string[]): string {
  return items.map((item) => listItem(item)).join('\n');
}

/**
 * A line without its `- ` list marker. A hyphen with text right after it, as in
 * `-p`, belongs to the text.
 */
export function stripListMarker(line: string): string {
  return line.replace(/^-(?:\s+|$)/, '');
}
