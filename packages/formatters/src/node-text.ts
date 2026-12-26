import { nodeContent as readNode, trimText, type Value } from '@promptscript/core';
import {
  endsInBlock,
  isHiddenText,
  LINE_END,
  ownLine,
  plainLine,
  startsWithLevel,
} from './block-start.js';
import { createFenceTracker } from './code-fences.js';

export { entriesFirst, nodeText } from '@promptscript/core';

const FENCE_RUN = /^(?:`{3,}|~{3,})$/;

/** Whether the last line of a text, below another one, is only a fence. */
function endsWithFence(text: string): boolean {
  const at = Math.max(text.lastIndexOf('\n'), text.trimEnd().lastIndexOf('\r'));
  return at >= 0 && FENCE_RUN.test(text.slice(at + 1).trim());
}

/**
 * Whether a text of more lines leaves a fence open, so the next line is code. A fence in a
 * list item ends there, as the next line is not indented.
 */
function isCodeBelow(text: string): boolean {
  if (!LINE_END.test(text)) return false;
  const lines = [...text.split(LINE_END), 'text'];
  const track = createFenceTracker(lines);
  return lines.map((line, index) => track(line, index)).at(-1) === 'code';
}

/** The text of a block as a value. Only a list, a fence or code keeps the indentation of its first line. */
export function blockText(value: string): string {
  const text = trimText(value);
  return startsWithLevel(text) ? text : text.trim();
}

/** The values a content node holds. Its text keeps the indentation of a block at its start. */
export function nodeContent(value: Value): Value | undefined {
  return readNode(value, blockText);
}

/**
 * Join values with `, `, or another mark. A fence is only one on a line of its own, so no
 * value goes behind its closer and no opener goes behind other text. The other blocks are
 * the same, and a value below one of them needs a blank line to be outside of it. In a fence
 * without a closer each value is a line of the code as it is, and can close the fence.
 */
export function joinValues(values: readonly string[], mark = ','): string {
  const [first = '', ...rest] = values;
  let joined = first;
  // The end of the joined text, from the last value which was not written into an open fence
  let part = first;
  for (const value of rest) {
    const isInBlock = LINE_END.test(part) && endsInBlock(part);
    if (isCodeBelow(part)) {
      joined += `\n${value}`;
      part += `\n${value}`;
    } else if (isInBlock || endsWithFence(joined)) {
      part = `\n${plainLine(value)}`;
      joined += isInBlock ? `\n${part}` : part;
    } else {
      // Behind other text, a value of one line starts no block
      part = value;
      joined += `${mark}${behind(value)}`;
    }
  }
  // With the next value on a line below, a first value such as `[Version]: 1.2.3` would not show
  const isApart = joined.startsWith(`${mark}\n`, first.length);
  return isApart && isHiddenText(first) ? `\\${joined}` : joined;
}

/** A text behind another one, on the same line when it can be there. */
export function behind(text: string): string {
  const start = ownLine(text);
  return start === undefined ? ` ${text}` : `${start}${text}`;
}

/** `label: text`, with a Markdown block which starts the text below the label. */
export function labelled(label: string, text: string): string {
  return `${label}:${behind(text)}`;
}
