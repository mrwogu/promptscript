/**
 * YAML parsing whose errors never hold text of the file. A config or a lockfile can have a
 * token or a URL password on the broken line, and the YAML parser quotes that line.
 */
import { describeYamlError } from '@promptscript/core';
import { isAlias, parse, parseDocument, visit, type Document, type ToJSOptions } from 'yaml';

export { describeYamlError };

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
