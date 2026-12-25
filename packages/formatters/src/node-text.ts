import { nodeContent as readNode, trimText, type Value } from '@promptscript/core';
import { endsInBlock, ownLine, plainLine, startsWithLevel } from './block-start.js';
import { createFenceTracker } from './code-fences.js';

export { entriesFirst, nodeText } from '@promptscript/core';

const FENCE_RUN = /^(?:`{3,}|~{3,})$/;

/** Whether the last line of a text, below another one, is only a fence. */
function endsWithFence(text: string): boolean {
  const at = text.lastIndexOf('\n');
  return at >= 0 && FENCE_RUN.test(text.slice(at + 1).trim());
}

/** Whether text on the next line is code. A fence in a list item ends there, as the text is not indented. */
function isCodeBelow(text: string): boolean {
  const lines = [...text.split('\n'), 'text'];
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

/** The text with a value on a line below it, and the part which tells if a block is open at its end. */
function joinBelow(text: string, value: string, isInBlock: boolean): [string, string] {
  if (isCodeBelow(text)) {
    // The value can close the fence, so all of the text counts
    const joined = `${text}\n${value}`;
    return [joined, joined];
  }
  const written = `\n${plainLine(value)}`;
  return [`${text}${isInBlock ? '\n' : ''}${written}`, written];
}

/**
 * Join values with `, `, or another mark. A fence is only one on a line of its own, so no
 * value goes behind its closer and no opener goes behind other text. The other blocks are
 * the same, and a value below one of them needs a blank line to be outside of it. In a fence
 * without a closer the value is code, where an escape would be shown.
 */
export function joinValues(values: readonly string[], mark = ','): string {
  const [first = '', ...rest] = values;
  let joined = first;
  let isInBlock = first.includes('\n') && endsInBlock(first);
  for (const value of rest) {
    // Behind other text, a value of one line starts no block
    let written = value;
    if (isInBlock || endsWithFence(joined)) {
      [joined, written] = joinBelow(joined, value, isInBlock);
    } else {
      joined += `${mark}${behind(value)}`;
    }
    isInBlock = written.includes('\n') && endsInBlock(written);
  }
  return joined;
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
