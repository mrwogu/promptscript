import { indentWidth, nodeContent as readNode, trimText, type Value } from '@promptscript/core';
import { isListLine } from './code-fences.js';

export { entriesFirst, nodeText } from '@promptscript/core';

const FENCE_RUN = /^(?:`{3,}|~{3,})$/;

/** Whether the last line of a text, below another one, is only a fence. */
function endsWithFence(text: string): boolean {
  const at = text.lastIndexOf('\n');
  return at >= 0 && FENCE_RUN.test(text.slice(at + 1).trim());
}

/**
 * The line breaks in front of a text which has to start on a line of its own: a
 * fence, a list or indented code with more lines below. Undefined for other texts.
 */
export function ownLine(text: string): '\n' | '\n\n' | undefined {
  const [first = '', ...rest] = text.split('\n');
  const indent = indentWidth(first);
  if (rest.length === 0) return undefined;
  // Only a blank line starts code, or a list which does not count from one
  if (indent >= 4 || /^\s*0*(?:[2-9]|[1-9]\d+|0(?=[.)]))[.)]\s/.test(first)) return '\n\n';
  return isListLine(first) || /^\s*(?:```|~~~)/.test(first) ? '\n' : undefined;
}

/** The text of a block as a value. Prose loses the extra indentation of its first line. */
export function blockText(value: string): string {
  const text = trimText(value);
  return ownLine(text) === undefined ? text.trim() : text;
}

/** The values a content node holds. Its text keeps the levels of a list or code at its start. */
export function nodeContent(value: Value): Value | undefined {
  return readNode(value, blockText);
}

/**
 * Join values with `, `, or another mark. A fence is only one on a line of its own, so no
 * value goes behind its closer and no opener goes behind other text. A list is the same.
 */
export function joinValues(values: readonly string[], mark = ','): string {
  return values.reduce((joined, value, index) => {
    if (index === 0) return value;
    if (endsWithFence(joined)) return `${joined}\n${value}`;
    return `${joined}${mark}${behind(value)}`;
  }, '');
}

/** A text behind another one, on the same line when it can be there. */
export function behind(text: string): string {
  const start = ownLine(text);
  return start === undefined ? ` ${text}` : `${start}${text}`;
}

/** `label: text`, with a fence, a list or code which starts the text below the label. */
export function labelled(label: string, text: string): string {
  return `${label}:${behind(text)}`;
}
