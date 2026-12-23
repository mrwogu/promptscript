/**
 * Split a tool list written as one string. Items are separated by commas or
 * line breaks, and a line may start with a `- ` list marker. Commas inside
 * parentheses stay, so `Bash(git add:*, git commit:*)` is one tool, and a line
 * break inside parentheses that are closed becomes a space. Items are trimmed
 * and empty items are dropped.
 *
 * @internal
 */
export function splitToolList(value: string): string[] {
  const text = value.replaceAll(/^[ \t]*-(?:[ \t]+|$)/gm, '');
  const closed = closedParentheses(text);
  const items: string[] = [];
  const open: number[] = [];
  let current = '';
  let isJoining = false;
  const endItem = (): void => {
    items.push(current.trim());
    current = '';
  };
  const breakLine = (): void => {
    if (open.some((at) => closed.has(at))) {
      current = `${current.trimEnd()} `;
      isJoining = true;
    } else {
      open.length = 0;
      endItem();
    }
  };
  const addChar = (char: string, index: number): void => {
    isJoining = false;
    if (char === '(') open.push(index);
    if (char === ')') open.pop();
    if (char === ',' && open.length === 0) endItem();
    else current += char;
  };
  for (let index = 0; index < text.length; index++) {
    const char = text[index]!;
    if (char === '\n' || char === '\r') breakLine();
    else if (!isJoining || char.trim()) addChar(char, index);
  }
  endItem();
  return items.filter((item) => item.length > 0);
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
