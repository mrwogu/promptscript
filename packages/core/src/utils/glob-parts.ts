/**
 * Matching of glob patterns. A table of the reachable positions of the name keeps the time at
 * pattern length times name length.
 */

/**
 * One part of a pattern, which takes some characters of the name.
 *
 * @internal
 */
export type GlobPart =
  | { kind: 'char'; fits: (character: string) => boolean }
  /** `*` and `**` */
  | { kind: 'star' | 'globstar' }
  /** `**` with the slash behind it, or nothing. `min` is how many characters are before the slash */
  | { kind: 'folders'; min: 0 | 1 };

const LINE_BREAKS: ReadonlySet<string> = new Set(['\n', '\r', '\u2028', '\u2029']);

/**
 * A part which takes this character.
 *
 * @internal
 */
export function literalPart(expected: string): GlobPart {
  return { kind: 'char', fits: (character) => character === expected };
}

/**
 * A part which takes one character of a folder or file name, for `?`.
 *
 * @internal
 */
export function anyCharacterPart(): GlobPart {
  return { kind: 'char', fits: (character) => character !== '/' };
}

/** The positions of the name which are reachable behind the folders. */
function stepFolders(min: number, name: string, reached: readonly boolean[]): boolean[] {
  const next = [reached[0]!];
  let open = false;
  for (let at = 1; at <= name.length; at++) {
    // `open`: the characters before the one at this position can belong to the folders
    open = (open || (min === 1 && at > 1 && reached[at - 2]!)) && !LINE_BREAKS.has(name[at - 2]!);
    if (min === 0) open ||= reached[at - 1]!;
    next.push(reached[at]! || (open && name[at - 1] === '/'));
  }
  return next;
}

/** The positions of the name which are reachable behind the part. */
function step(part: GlobPart, name: string, reached: readonly boolean[]): boolean[] {
  if (part.kind === 'folders') return stepFolders(part.min, name, reached);
  if (part.kind === 'char') {
    return reached.map((_, at) => at > 0 && reached[at - 1]! && part.fits(name[at - 1]!));
  }
  let open = false;
  return reached.map((is, at) => {
    const previous = name.charAt(at - 1);
    const stops = part.kind === 'star' ? previous === '/' : LINE_BREAKS.has(previous);
    open = is || (open && !stops);
    return open;
  });
}

/**
 * For each position of the name, whether the parts can take all characters before it. The last
 * one tells if they take the whole name.
 *
 * @internal
 */
export function reachedPositions(parts: readonly GlobPart[], name: string): boolean[] {
  let reached = Array.from({ length: name.length + 1 }, (_, at) => at === 0);
  for (const part of parts) reached = step(part, name, reached);
  return reached;
}

/**
 * The parts of a pattern with only the wildcards `*`, `**` and `?`. All other characters stand
 * for themselves.
 *
 * @param hasFolders - Whether `**` with a slash behind it can also stand for nothing
 *
 * @internal
 */
export function wildcardParts(pattern: string, hasFolders = false): GlobPart[] {
  const parts: GlobPart[] = [];
  for (const [text] of pattern.matchAll(/\*\*\/|\*\*|[\s\S]/g)) {
    if (text === '**/') {
      if (hasFolders) parts.push({ kind: 'folders', min: 0 });
      else parts.push({ kind: 'globstar' }, literalPart('/'));
    } else if (text === '**') parts.push({ kind: 'globstar' });
    else if (text === '*') parts.push({ kind: 'star' });
    else parts.push(text === '?' ? anyCharacterPart() : literalPart(text));
  }
  return parts;
}
