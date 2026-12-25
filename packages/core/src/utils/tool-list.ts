import type { Value } from '../types/index.js';
import { textField, textList } from './text-field.js';

/**
 * Split a tool list written as one string. Items are separated by commas or
 * line breaks, and an item may start with `- ` list markers. Commas inside
 * parentheses stay, so `Bash(git add:*, git commit:*)` is one tool, and a line
 * break inside parentheses that are closed becomes a space. Items are trimmed
 * and empty items are dropped.
 *
 * @internal
 */
export function splitToolList(value: string): string[] {
  const closed = closedParentheses(value);
  const items: string[] = [];
  const open: number[] = [];
  /** How many of the open parentheses are closed later. */
  let closing = 0;
  let current: string[] = [];
  let isItemStart = true;
  let isJoining = false;
  const endItem = (): void => {
    items.push(current.join('').trim());
    current = [];
    isItemStart = true;
  };
  const breakLine = (): void => {
    if (closing === 0) {
      open.length = 0;
      endItem();
    } else if (!isJoining) {
      while (current.at(-1)?.trim() === '') current.pop();
      current.push(' ');
      isJoining = true;
    }
  };
  const addChar = (char: string, index: number): void => {
    isJoining = false;
    if (char === '(') {
      open.push(index);
      if (closed.has(index)) closing++;
    }
    if (char === ')' && closed.has(open.pop() ?? -1)) closing--;
    if (char === ',' && open.length === 0) endItem();
    else current.push(char);
  };
  const isMarker = (index: number): boolean =>
    isItemStart && value[index] === '-' && /^(?:[\s,]|$)/.test(value.charAt(index + 1));
  for (let index = 0; index < value.length; index++) {
    const char = value[index]!;
    if (char === '\n' || char === '\r') breakLine();
    else if (!isMarker(index) && (!isJoining || char.trim())) {
      if (char.trim()) isItemStart = false;
      addChar(char, index);
    }
  }
  endItem();
  return items.filter((item) => item.length > 0);
}

/** Split at the spaces outside of parentheses which are closed: `Bash(git add:*)` is one tool. */
function splitAtSpaces(item: string): string[] {
  const tools: string[] = [];
  let open: string[] = [];
  let depth = 0;
  for (const word of item.split(/\s+/)) {
    open.push(word);
    depth += word.split('(').length - word.split(')').length;
    if (depth > 0) continue;
    tools.push(open.join(' '));
    open = [];
    depth = 0;
  }
  return [...tools, ...open];
}

/**
 * The tools of a skill, written as a list or as one text with spaces, commas or line breaks
 * between them. A blank name is left out. Undefined for a blank text and for any other value.
 *
 * @internal
 */
export function skillTools(value: Value | undefined): string[] | undefined {
  if (Array.isArray(value)) return textList(value).filter((tool) => tool.trim() !== '');
  const tools = splitToolList(textField(value) ?? '').flatMap(splitAtSpaces);
  return tools.length > 0 ? tools : undefined;
}

/** The positions of the opening parentheses that are closed later. */
function closedParentheses(text: string): ReadonlySet<number> {
  const open: number[] = [];
  const closed = new Set<number>();
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '(') open.push(index);
    if (text[index] !== ')') continue;
    const start = open.pop();
    if (start !== undefined) closed.add(start);
  }
  return closed;
}

/** The `- ` markers and commas in front of an item, as `splitToolList` reads them. */
const LEADING_MARKERS = /^(?:(?:-(?=[\s,])|,)\s*)+/;

/**
 * The tool that one item of a list names, undefined when it names none or
 * several. A one line item whose first and last part are no names by themselves,
 * such as `Bash(echo ':)', x)`, is one tool as written, without its markers: an
 * item that we can not read for sure is kept. The first part is no name either
 * when a quote in it has no pair. The last part is not checked for that, so that
 * apostrophes do not join two patterns.
 *
 * @internal
 */
export function toolListItem(item: string): string | undefined {
  const names = splitToolList(item);
  if (names.length <= 1) return names[0];
  const written = item.trim().replace(LEADING_MARKERS, '');
  const first = names[0]!;
  const isFirstCut = !isCompleteName(first) || hasOpenQuote(first);
  const isOne = isFirstCut && !isCompleteName(names.at(-1)!);
  return isOne && !/[\r\n]/.test(written) ? written : undefined;
}

/** A name, with nothing after the parenthesis that closes the first one. */
function isCompleteName(name: string): boolean {
  let depth = 0;
  for (let index = name.indexOf('('); index >= 0 && index < name.length; index++) {
    if (name[index] === '(') depth++;
    if (name[index] === ')' && --depth === 0) return index === name.length - 1;
  }
  return !name.includes('(') && !name.includes(')');
}

function hasOpenQuote(text: string): boolean {
  return ["'", '"'].some((quote) => text.split(quote).length % 2 === 0);
}
