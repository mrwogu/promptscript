import { anyCharacterPart, literalPart, reachedPositions, type GlobPart } from '@promptscript/core';

/** Where the class which opens at `open` closes, or -1. An escaped bracket does not close it. */
function classEnd(pattern: string, open: number): number {
  for (let at = open + 1; at < pattern.length; at++) {
    if (pattern[at] === '\\') at++;
    else if (pattern[at] === ']') return at;
  }
  return -1;
}

/** The part which starts at `at`, and where the next one starts. */
function readPart(pattern: string, at: number): [GlobPart, number] {
  const character = pattern.charAt(at);
  if (character === '*') {
    if (pattern[at + 1] !== '*') return [{ kind: 'star' }, at + 1];
    return pattern[at + 2] === '/'
      ? [{ kind: 'folders', min: 1 }, at + 3]
      : [{ kind: 'globstar' }, at + 2];
  }
  if (character === '?') return [anyCharacterPart(), at + 1];
  const close = character === '[' ? classEnd(pattern, at) : -1;
  if (close < 0) return [literalPart(character), at + 1];
  // A class takes one character, so its expression has nothing to try again
  const expression = new RegExp(pattern.slice(at, close + 1));
  return [{ kind: 'char', fits: (other) => expression.test(other) }, close + 1];
}

/**
 * Compile a pattern: `*` takes characters of one folder, `**` any path, `?` one character and
 * `[abc]` one of a class. A trailing `/` matches a folder and all below it.
 */
export function compileGlob(pattern: string): (name: string) => boolean {
  const isFolder = pattern.endsWith('/');
  const body = isFolder ? pattern.slice(0, -1) : pattern;
  const parts: GlobPart[] = [];
  for (let at = 0; at < body.length;) {
    const [part, next] = readPart(body, at);
    parts.push(part);
    at = next;
  }

  return (name) => {
    const reached = reachedPositions(parts, name);
    if (!isFolder) return reached[name.length]!;
    return reached.some((is, at) => is && (at === name.length || name[at] === '/'));
  };
}
