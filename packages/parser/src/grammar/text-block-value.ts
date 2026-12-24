interface TextBlockValue {
  value: string;
  /** Where the value starts in the text between the quotes. */
  offset: number;
}

const indentOf = (line: string): string => /^[ \t]*/.exec(line)![0];

/** The shortest indent of the lines with text. */
function commonIndent(lines: string[]): string {
  let shortest: string | undefined;
  for (const line of lines) {
    if (line.trim() === '') continue;
    const indent = indentOf(line);
    if (shortest === undefined || indent.length < shortest.length) shortest = indent;
    if (shortest === '') break;
  }
  return shortest ?? '';
}

/**
 * Read the text between the quotes of a text block. The indent that all lines share is the
 * layout of the source file, so it goes. The rest of the indent is part of the text, also on the
 * first line, where it can make an indented code block. The first line loses it only when it
 * stands behind the quotes, or when tabs and spaces are mixed, so that nothing says how deep it is.
 */
export function readTextBlockValue(body: string): TextBlockValue {
  const [first = '', ...rest] = body.split('\n');
  const indent = commonIndent(rest);
  const value = [first, ...rest.map((line) => line.slice(indent.length))].join('\n').trim();
  const textStart = body.length - body.trimStart().length;
  const lineStart = body.lastIndexOf('\n', textStart - 1) + 1;
  const space = body.slice(lineStart, textStart);
  // Such as a byte order mark, which is not an indent
  const hasOtherSpace = /[^ \t]/.test(space);
  if (value === '' || lineStart === 0 || hasOtherSpace || !space.startsWith(indent)) {
    return { value, offset: textStart };
  }
  return { value: space.slice(indent.length) + value, offset: lineStart + indent.length };
}
