/**
 * What a message may repeat of a value which the user wrote. A message names the block and the
 * field, so a value which is no plain word or name is left out, or named by its kind.
 */

const MAX_WORD_LENGTH = 24;
const MAX_NAME_LENGTH = 64;
const MAX_NAME_PARTS = 12;
/** Names have few parts such as `v1`, `4o` or `llama3`, and few of one or two letters. */
const MAX_ODD_PARTS = 2;

/** The start of the names which services give to their keys. */
const KEY_START = /^(?:sk|pk|rk|gh[a-z]|pat|key|token|bearer|basic)(?:[^a-z]|$)/i;
/** The end of a model name: `@20250805`, `:latest`, `:8b` or `[1m]`. */
const VERSION_END = /(?:@\d{8}|:(?:latest|\d[a-z\d]{0,3})|\[1m\])$/;
const LETTERS = /^(?:[A-Z]?[a-z]{1,13}|[A-Z]{1,5})$/;
const DIGITS = /^\d{1,8}$/;
const LETTERS_WITH_DIGITS = /^(?:[a-z]{2,5}\d{1,2}|(?=[a-z\d]*[a-z])[a-z\d]{1,4})$/i;

function hasFew(parts: readonly string[], odd: RegExp): boolean {
  return parts.filter((part) => odd.test(part)).length <= MAX_ODD_PARTS;
}

function isPlainPart(part: string): boolean {
  return LETTERS.test(part) || DIGITS.test(part) || LETTERS_WITH_DIGITS.test(part);
}

/**
 * The text when it reads like the name of a model or a tool, for example `claude-opus-4-1` or
 * `mcp__github__get_*`. Otherwise nothing, and the message leaves it out.
 */
export function plainName(text: string): string | undefined {
  if (text === '*') return text;
  if (text.length > MAX_NAME_LENGTH || !/^[a-z*]/i.test(text) || KEY_START.test(text)) {
    return undefined;
  }
  const parts = text
    .replace(/^custom:/, '')
    .replace(VERSION_END, '')
    .replaceAll('*', '')
    .replace(/([a-z])(?=[A-Z])/g, '$1-')
    .split(/[-._/ ]+/)
    .filter(Boolean);
  const isName =
    parts.length <= MAX_NAME_PARTS &&
    parts.every(isPlainPart) &&
    hasFew(parts, /^[a-z]{1,2}$/i) &&
    hasFew(parts, /[a-z]\d|\d[a-z]/i);
  return isName ? text : undefined;
}

/** The text when it is a short word without digits, such as a wrong value of a closed list. */
export function plainWord(text: string): string | undefined {
  return text.length > MAX_WORD_LENGTH || /\d/.test(text) ? undefined : plainName(text);
}

/** The shown text in quotes behind the name of its field, or nothing. */
export function quoteShown(text: string | undefined): string {
  return text === undefined ? '' : ` "${text}"`;
}

/** The kind of a value from a YAML file or a config, for a message which does not repeat it. */
export function valueKind(value: unknown): string {
  if (value === null || value === undefined) return 'no value';
  if (Array.isArray(value)) return 'a list';
  if (typeof value === 'string') return 'a text';
  if (typeof value === 'boolean') return 'a boolean';
  return typeof value === 'object' ? 'a mapping' : 'a number';
}
