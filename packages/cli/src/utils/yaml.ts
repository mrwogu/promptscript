/**
 * YAML parsing whose errors never hold text of the file. A config or a lockfile can have a
 * token or a URL password on the broken line, and the YAML parser quotes that line.
 */
import { isAlias, parse, parseDocument, visit, type Document, type ToJSOptions } from 'yaml';

/** The parts of a YAML reason that repeat text of the file, and what takes their place. */
const QUOTED_SOURCE: [RegExp, string][] = [
  [
    /^(Block scalar header includes extra characters|Invalid escape sequence|Unresolved alias \([^)]*\)|Unresolved tag|Unresolved plain scalar|Unsupported YAML version|Unknown directive|Not a valid tag|Could not resolve tag|Ordered maps must not include duplicate keys)[\s:][\s\S]*$/,
    '$1',
  ],
  [/^Verbatim tags aren't resolved\b[\s\S]*$/, "Verbatim tags aren't resolved"],
  [/^The [\s\S]* tag has no suffix$/, 'A tag has no suffix'],
];

/** The line and column of a character, both counted from 1. */
export function positionAt(source: string, offset: number): string {
  const lines = source.slice(0, offset).split('\n');
  return `at line ${lines.length}, column ${(lines.at(-1) as string).length + 1}`;
}

/** The place of the first alias without an anchor; the error of `toJS` does not have it. */
export function unresolvedAliasPlace(doc: Document, source: string): string | undefined {
  let place: string | undefined;
  visit(doc, {
    Alias: (_key, node) => {
      if (!isAlias(node) || node.resolve(doc)) return undefined;
      place = positionAt(source, node.range?.[0] ?? 0);
      return visit.BREAK;
    },
  });
  return place;
}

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

/**
 * `parse` of the `yaml` package with errors that are safe to print. Warnings are not
 * printed, as the parser quotes the source in them.
 * @throws Error with the reason and the place of the first YAML error.
 */
export function parseYaml(text: string, options: ToJSOptions = {}): unknown {
  let failure: unknown;
  try {
    return parse(text, { ...options, logLevel: 'error' }) as unknown;
  } catch (error) {
    failure = error;
  }
  // Only the alias error of `toJS` comes without a position
  const place =
    failure instanceof ReferenceError
      ? unresolvedAliasPlace(parseDocument(text, { logLevel: 'error' }), text)
      : undefined;
  // Thrown outside the catch: the YAML error quotes the file, so it is no cause
  throw new Error(describeYamlError(failure, place));
}
