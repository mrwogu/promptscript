/** The text of YAML errors without the source which the `yaml` library quotes in them. */

/** The parts of a YAML reason that repeat text of the file, and what takes their place. */
const QUOTED_SOURCE: [RegExp, string][] = [
  [
    /^(Block scalar header includes extra characters|Invalid escape sequence|Unresolved alias \([^)]*\)|Unresolved tag|Unresolved plain scalar|Unsupported YAML version|Unknown directive|Not a valid tag|Could not resolve tag|Ordered maps must not include duplicate keys)[\s:][\s\S]*$/,
    '$1',
  ],
  [/^Verbatim tags aren't resolved\b[\s\S]*$/, "Verbatim tags aren't resolved"],
  [/^The [\s\S]* tag has no suffix$/, 'A tag has no suffix'],
];

/**
 * The reason of a YAML error or warning and its place, without the quoted source.
 * @param place - Used when the error has no position of its own.
 */
export function describeYamlError(error: unknown, place?: string): string {
  const { message, linePos } = error as {
    message: string;
    linePos?: [{ line: number; col: number }];
  };
  let reason = String(message.split('\n')[0]).replace(/ at line \d+, column \d+:?$/, '');
  // A `${VAR}` of the config is the name of a variable, not a value, so it may stay
  const expression = /: \$\{[A-Za-z_]\w*\}$/.exec(reason)?.[0] ?? '';
  for (const [pattern, replacement] of QUOTED_SOURCE) {
    if (pattern.test(reason)) reason = reason.replace(pattern, replacement) + expression;
  }
  const start = linePos?.[0];
  const where = start ? `at line ${start.line}, column ${start.col}` : place;
  return where ? `${reason} ${where}` : reason;
}
