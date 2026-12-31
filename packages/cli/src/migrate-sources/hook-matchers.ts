/** Escapes and character classes first, so that their letters are no names. */
const TOKENS = /\\.|\[(?:\\.|[^\]\\])*(?:\]|$)|[\w-]+/gs;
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

/** A list of names as an expression, and nothing for a matcher which takes every tool. */
export function sharedMatcher(matcher: string): string | undefined {
  const text = matcher.trim();
  if (text === '' || text === '*') return undefined;
  if (!NAME_LIST.test(text)) return text;
  const names = text.split(/[|,]/).map((name) => name.trim());
  return names.filter((name) => name !== '').join('|') || undefined;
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
