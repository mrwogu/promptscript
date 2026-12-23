import { createFenceTracker } from './code-fences.js';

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
  const [first = '', ...rest] = item.split('\n');
  const [head, ...fence] = splitLabelledFence(first);
  const pad = ' '.repeat(marker.length + 1);
  const track = createFenceTracker();
  track(head);
  const tail = [...fence, ...rest].map((line) => {
    const isCode = track(line) === 'code';
    return line.trim() || (isCode && line) ? `${pad}${line}` : '';
  });
  return [`${marker} ${head}`, ...tail].join('\n');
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

/** The lines of a step below its first one, without the indent they share. */
function outdent(lines: readonly string[]): string[] {
  const indents = lines.filter((line) => line.trim()).map((line) => line.search(/\S/));
  const shared = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(shared));
}

/**
 * The steps written as lines of text. A line that is not indented starts a step,
 * and loses its own `1. ` or `- ` marker. Indented lines and fenced code stay
 * with the step above them.
 */
export function textSteps(text: string): string[] {
  const track = createFenceTracker();
  const steps: Array<{ head: string; rest: string[] }> = [];
  let blanks: string[] = [];
  for (const line of text.split('\n')) {
    const kind = track(line);
    if (kind === 'text' && !line.trim()) {
      blanks.push('');
      continue;
    }
    const step = steps.at(-1);
    if (!step || (kind === 'text' && /^\S/.test(line))) {
      const head = stripListMarker(line.trim().replace(/^\d+\.(?:\s+|$)/, ''));
      steps.push({ head, rest: [] });
    } else {
      step.rest.push(...blanks, line);
    }
    blanks = [];
  }
  return steps.map(({ head, rest }) => [head, ...outdent(rest)].join('\n'));
}
