export { entriesFirst, nodeContent, nodeText } from '@promptscript/core';

const OPENS_WITH_FENCE = /^(?:```|~~~)[^\n]*\n/;
const FENCE_RUN = /^(?:`{3,}|~{3,})$/;

/** Whether the last line of a text, below another one, is only a fence. */
function endsWithFence(text: string): boolean {
  const at = text.lastIndexOf('\n');
  return at >= 0 && FENCE_RUN.test(text.slice(at + 1).trim());
}

/**
 * Join values with `, `. A fence is only one on a line of its own, so no value
 * goes behind its closer and no opener goes behind other text.
 */
export function joinValues(values: readonly string[]): string {
  return values.reduce((joined, value, index) => {
    if (index === 0) return value;
    if (endsWithFence(joined)) return `${joined}\n${value}`;
    return `${joined}${OPENS_WITH_FENCE.test(value) ? ',\n' : ', '}${value}`;
  }, '');
}

/** Whether a text starts with a fence, which has to start its line. */
export function opensWithFence(text: string): boolean {
  return OPENS_WITH_FENCE.test(text);
}

/** `label: text`, with a fence which starts the text below the label. */
export function labelled(label: string, text: string): string {
  return `${label}:${OPENS_WITH_FENCE.test(text) ? '\n' : ' '}${text}`;
}
