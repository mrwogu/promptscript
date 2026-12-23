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

/** A line below the first one of a step, with the group it is outdented with. */
interface StepLine {
  group: number;
  line: string;
}

/** Remove the indent that the lines of each group share. */
function outdent(lines: readonly StepLine[]): string[] {
  const shared = new Map<number, number>();
  for (const { group, line } of lines) {
    if (!line.trim()) continue;
    const indent = line.search(/\S/);
    shared.set(group, Math.min(shared.get(group) ?? indent, indent));
  }
  return lines.map(({ group, line }) => line.slice(shared.get(group) ?? 0));
}

/** A line that is not in code starts a step, unless it is indented or only a fence. */
function startsStep(line: string, isFirst: boolean): boolean {
  if (!line.trim()) return false;
  return isFirst || (/^\S/.test(line) && !isFenceLine(line));
}

/** The first line of a step, and whether it opens a fence, also after a label. */
function readHead(line: string, track: (line: string) => string): [string, boolean] {
  const head = stripListMarker(line.trim().replace(/^\d+\.(?:\s+|$)/, ''));
  // The marker is gone, so that it does not count as a list around the fence.
  const [label, opener] = splitLabelledFence(head);
  // Without a fence the line keeps its marker, so a fence below belongs to the item.
  if (!opener && !isFenceLine(head)) {
    track(line);
    return [head, false];
  }
  let kind = track(label);
  if (opener) kind = track(opener);
  return [head, kind === 'open'];
}

/**
 * The group of a line below a head: `opened` inside a fence that is not
 * indented, which keeps its own indent apart from the other lines, else 0.
 */
function groupOf(kind: string, line: string, current: number, opened: number): number {
  if (kind === 'open') return /^\S/.test(line) ? opened : 0;
  return kind === 'text' ? 0 : current;
}

/**
 * The steps written as lines of text. A line that is not indented starts a step,
 * and loses its own `1. ` or `- ` marker. Indented lines and fenced code stay
 * with the step above them.
 */
export function textSteps(text: string): string[] {
  const track = createFenceTracker();
  const steps: Array<{ head: string; rest: StepLine[] }> = [];
  let blanks: StepLine[] = [];
  let isCode = false;
  let group = 0;
  for (const [index, line] of text.split('\n').entries()) {
    // In code, a line that ends the list item of the fence is text again.
    const tracked = isCode ? track(line) : undefined;
    if ((!isCode || tracked === 'text') && startsStep(line, steps.length === 0)) {
      const [head, opens] = readHead(line, track);
      isCode = opens;
      group = opens ? index + 1 : 0;
      steps.push({ head, rest: [] });
      blanks = [];
      continue;
    }
    const kind = tracked ?? track(line);
    isCode = kind === 'open' || kind === 'code';
    group = groupOf(kind, line, group, index + 1);
    if (kind === 'text' && !line.trim()) {
      blanks.push({ group: 0, line: '' });
    } else {
      steps.at(-1)?.rest.push(...blanks, { group, line });
      blanks = [];
    }
  }
  return steps.map(({ head, rest }) => [head, ...outdent(rest)].join('\n'));
}
