/** Escapes and character classes first, so that their letters are no names. */
const TOKENS = /\\.|\[(?:\\.|[^\]\\])*[\]\\]?|[\w-]+/gs;
const NAME_LIST = /^[\w\-, |]+$/;

const OPENCODE_NAMES = new Map([
  ['Bash', 'bash'],
  ['Read', 'read'],
  ['Write', 'write'],
  ['Edit', 'edit'],
]);
const FACTORY_NAMES = new Map([
  ['Bash', 'Execute'],
  ['Write', 'Create'],
  ['WebFetch', 'FetchUrl'],
  ['Agent', 'Task'],
]);

function withNames(matcher: string, names: ReadonlyMap<string, string>): string {
  return matcher.replaceAll(TOKENS, (token) => names.get(token) ?? token);
}

/** A name, or the start of one */
const NAME = /^[\w-]+(?:\.\*)?$/;

/** The items of a list, also one with spaces around them. */
function itemsOf(text: string): string[] {
  const items = text.split(/[|,]/).map((item) => item.trim());
  return items.filter((item) => item !== '');
}

/** A list of names as an expression, and nothing for a matcher which takes every tool. */
export function sharedMatcher(matcher: string): string | undefined {
  const text = matcher.trim();
  if (text === '' || text === '*') return undefined;
  const items = itemsOf(text);
  if (NAME_LIST.test(text)) return items.join('|') || undefined;
  if (!/[, ]/.test(text) || !items.every((item) => NAME.test(item))) return text;
  // An expression can match a part of a name, and a name in a list is the whole one
  return `^(?:${items.join('|')})$`;
}

/** Whether a comma is there which is no part of an expression, so no name can match. */
export function isUnclearList(matcher: string): boolean {
  const text = sharedMatcher(matcher);
  if (text === undefined) return false;
  // An open bracket goes to the end, or a search would start again at each one. Its text counts.
  const parts = /\\.|\[(?:\\.|[^\]\\])*\]?|\{[\d, ]*\}/gs;
  const plain = text.replaceAll(parts, (part) =>
    part.startsWith('[') && !part.endsWith(']') ? part : ''
  );
  let depth = 0;
  for (const char of plain) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth <= 0) return true;
  }
  return false;
}

/** The matcher for the tools of OpenCode, whose names are in lower case. */
export function opencodeMatcher(matcher: string): { matcher: string; unknown: string[] } {
  const named = withNames(matcher, OPENCODE_NAMES);
  const unknown = [...named.matchAll(TOKENS)].map(([token]) => token).filter(isCapitalized);
  // OpenCode looks for the text anywhere in a name, and `write` is also in `todowrite`
  const isList = named !== matcher && NAME_LIST.test(matcher);
  return { matcher: isList ? `^(?:${named})$` : named, unknown: [...new Set(unknown)] };
}

function isCapitalized(token: string): boolean {
  return /^[A-Z]/.test(token);
}

/** Factory knows the names of Claude Code in a list of names, but not in an expression. */
export function factoryMatcher(matcher: string): string {
  if (NAME_LIST.test(matcher)) return matcher;
  return withNames(
    matcher.replaceAll(/\bmcp__([A-Za-z\d-]+(?:_[A-Za-z\d-]+)*)__/g, '$1___'),
    FACTORY_NAMES
  );
}
