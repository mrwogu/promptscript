/**
 * Matching of the patterns of `.skillignore`. A table of the reachable positions of the name
 * keeps the time at pattern length times name length.
 */

/** One part of a pattern, which takes some characters of the name. */
type Part =
  | { kind: 'char'; fits: (character: string) => boolean }
  /** `*`, `**` and `**` followed by a slash. */
  | { kind: 'star' | 'globstar' | 'folders' };

const LINE_BREAKS: ReadonlySet<string> = new Set(['\n', '\r', '\u2028', '\u2029']);

function literal(expected: string): Part {
  return { kind: 'char', fits: (character) => character === expected };
}

/** Where the class which opens at `open` closes, or -1. An escaped bracket does not close it. */
function classEnd(pattern: string, open: number): number {
  for (let at = open + 1; at < pattern.length; at++) {
    if (pattern[at] === '\\') at++;
    else if (pattern[at] === ']') return at;
  }
  return -1;
}

/** The part which starts at `at`, and where the next one starts. */
function readPart(pattern: string, at: number): [Part, number] {
  const character = pattern.charAt(at);
  if (character === '*') {
    if (pattern[at + 1] !== '*') return [{ kind: 'star' }, at + 1];
    return pattern[at + 2] === '/' ? [{ kind: 'folders' }, at + 3] : [{ kind: 'globstar' }, at + 2];
  }
  if (character === '?') return [{ kind: 'char', fits: (other) => other !== '/' }, at + 1];
  const close = character === '[' ? classEnd(pattern, at) : -1;
  if (close < 0) return [literal(character), at + 1];
  // A class takes one character, so its expression has nothing to try again
  const expression = new RegExp(pattern.slice(at, close + 1));
  return [{ kind: 'char', fits: (other) => expression.test(other) }, close + 1];
}

/** The positions of the name which are reachable behind the part. */
function step(part: Part, name: string, reached: readonly boolean[]): boolean[] {
  const next: boolean[] = [];
  let open = false;
  for (let at = 0; at <= name.length; at++) {
    const previous = name.charAt(at - 1);
    if (part.kind === 'char') {
      next.push(at > 0 && reached[at - 1]! && part.fits(previous));
    } else if (part.kind === 'folders') {
      // Nothing, or at least one character and then a slash
      if (at > 1) open = (open || reached[at - 2]!) && !LINE_BREAKS.has(name.charAt(at - 2));
      next.push(reached[at]! || (open && previous === '/'));
    } else {
      const stops = part.kind === 'star' ? previous === '/' : LINE_BREAKS.has(previous);
      open = reached[at]! || (open && !stops);
      next.push(open);
    }
  }
  return next;
}

/**
 * Compile a pattern: `*` takes characters of one folder, `**` any path, `?` one character and
 * `[abc]` one of a class. A trailing `/` matches a folder and all below it.
 */
export function compileGlob(pattern: string): (name: string) => boolean {
  const isFolder = pattern.endsWith('/');
  const body = isFolder ? pattern.slice(0, -1) : pattern;
  const parts: Part[] = [];
  for (let at = 0; at < body.length;) {
    const [part, next] = readPart(body, at);
    parts.push(part);
    at = next;
  }

  return (name) => {
    let reached = Array.from({ length: name.length + 1 }, (_, at) => at === 0);
    for (const part of parts) reached = step(part, name, reached);
    if (!isFolder) return reached[name.length]!;
    return reached.some((is, at) => is && (at === name.length || name[at] === '/'));
  };
}
