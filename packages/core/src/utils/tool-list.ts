/**
 * Split a tool list written as one string. Items are separated by commas or
 * line breaks, and a line may start with a `- ` list marker. Commas inside
 * parentheses stay, so `Bash(git add:*, git commit:*)` is one tool. Items are
 * trimmed and empty items are dropped.
 *
 * @internal
 */
export function splitToolList(value: string): string[] {
  return value
    .split(/[\r\n]+/)
    .flatMap((line) => splitLine(line.trim().replace(/^-(?:\s+|$)/, '')));
}

function splitLine(line: string): string[] {
  const items: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of line) {
    if (char === '(') depth++;
    if (char === ')' && depth > 0) depth--;
    if (char === ',' && depth === 0) {
      items.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  items.push(current.trim());
  return items.filter((item) => item.length > 0);
}
