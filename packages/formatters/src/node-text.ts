import { nodeContent as readNode, trimText, type Value } from '@promptscript/core';
import { endsInBlock, isHiddenText, ownLine, plainLine, startsWithLevel } from './block-start.js';

export { entriesFirst, nodeText } from '@promptscript/core';

const FENCE_RUN = /^(?:`{3,}|~{3,})$/;

/** Whether the last line of a text, below another one, is only a fence. */
function endsWithFence(text: string): boolean {
  const at = text.lastIndexOf('\n');
  return at >= 0 && FENCE_RUN.test(text.slice(at + 1).trim());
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
 * the same, and a value below one of them needs a blank line to be outside of it.
 */
export function joinValues(values: readonly string[], mark = ','): string {
  const [first = '', ...rest] = values;
  let joined = first;
  // The last piece tells how the text ends, without a search in all of it
  let piece = first;
  let isInBlock = first.includes('\n') && endsInBlock(first);
  for (const value of rest) {
    const isBelow = isInBlock || endsWithFence(piece);
    const below = plainLine(value);
    if (isInBlock) piece = `\n\n${below}`;
    else piece = isBelow ? `\n${below}` : `${mark}${behind(value)}`;
    joined += piece;
    // Behind other text, a value of one line starts no block
    const written = isBelow ? `\n${below}` : value;
    isInBlock = written.includes('\n') && endsInBlock(written);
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
