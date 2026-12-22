/** What a line is: a fence marker, a line of fenced code, or plain markdown. */
export type FenceLine = 'open' | 'close' | 'code' | 'text';

const MARKER = /^(`{3,}|~{3,})/;

/**
 * Follow fenced code blocks line by line. As in CommonMark, only a fence of the
 * same character, at least as long and with nothing after it, closes a block,
 * so `~~~` inside a backtick fence is code.
 */
export function createFenceTracker(): (line: string) => FenceLine {
  let fence = '';
  return (line) => {
    const trimmed = line.trim();
    const marker = MARKER.exec(trimmed)?.[1];
    if (fence) {
      if (marker?.startsWith(fence) && marker === trimmed) {
        fence = '';
        return 'close';
      }
      return 'code';
    }
    // A backtick run with more backticks on the line is an inline code span.
    if (!marker || (marker.startsWith('`') && trimmed.includes('`', marker.length))) return 'text';
    fence = marker;
    return 'open';
  };
}

/** Width of the leading whitespace of a line. */
export function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/** Remove the indentation of the opening fence from a line of its code. */
export function stripFenceIndent(line: string, fenceIndent: number): string {
  return line.slice(Math.min(indentOf(line), fenceIndent));
}

/**
 * Trim every line and collapse blank lines. Fenced code keeps its own
 * indentation and blank lines.
 */
export function trimOutsideCodeFences(text: string): string {
  const track = createFenceTracker();
  const result: string[] = [];
  let fenceIndent = 0;
  let pendingBlank = false;
  for (const line of text.split('\n')) {
    const kind = track(line);
    if (kind === 'code') {
      result.push(stripFenceIndent(line, fenceIndent));
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) {
      pendingBlank = result.length > 0;
      continue;
    }
    if (kind === 'open') fenceIndent = indentOf(line);
    if (pendingBlank) result.push('');
    pendingBlank = false;
    result.push(trimmed);
  }
  return result.join('\n');
}
