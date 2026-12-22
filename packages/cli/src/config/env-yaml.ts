import { isPair, isScalar, parseDocument, visit, type Document } from 'yaml';
import { interpolateEnvVars } from '@promptscript/core';

/**
 * While the YAML is parsed, the ASCII characters of each `${VAR}` expression are moved to
 * private use code points. The parser then sees an opaque word of the same length: a value or
 * default can never act as YAML syntax, `[${VAR}]` stays valid, and error columns stay right.
 */
const SHIFT = 0xe100;
const SHIFTED = /[\uE109\uE120-\uE17E]/g;
const SHIFTED_EXPRESSION = /\uE124\uE17B[^\uE17D]*\uE17D/g;
const STRING_TAG = 'tag:yaml.org,2002:str';

function hideExpression(expression: string): string {
  return expression.replace(/[\t -~]/g, (char) => String.fromCharCode(char.charCodeAt(0) + SHIFT));
}

/** Also restores part of an expression: an error message can cut a long source line. */
function showExpressions(text: string): string {
  return text.replace(SHIFTED, (char) => String.fromCharCode(char.charCodeAt(0) - SHIFT));
}

/** Hide the `${VAR}` and `${VAR:-default}` expressions of one line; an expression never spans lines. */
function hideLineExpressions(line: string): string {
  const head = /\$\{[A-Za-z_][A-Za-z0-9_]*(?:\}|:-)/g;
  let result = '';
  let cursor = 0;
  for (let match = head.exec(line); match; match = head.exec(line)) {
    const end = match[0].endsWith('}') ? head.lastIndex : line.indexOf('}', head.lastIndex) + 1;
    if (end === 0) break;
    result += line.slice(cursor, match.index) + hideExpression(line.slice(match.index, end));
    cursor = end;
    head.lastIndex = end;
  }
  return result + line.slice(cursor);
}

/** Type a plain (unquoted) value the way the YAML parser does: null, boolean, number or string. */
function resolvePlainScalar(doc: Document, text: string): unknown {
  for (const tag of doc.schema?.tags ?? []) {
    if (tag.default !== true || !('test' in tag) || !tag.test?.test(text)) continue;
    const resolved: unknown = tag.resolve(text, () => undefined, {});
    return isScalar(resolved) ? resolved.value : resolved;
  }
  return text;
}

/**
 * Parse config YAML and replace `${VAR}` and `${VAR:-default}` in its scalars, keys included.
 * An unquoted value keeps its YAML type after the replacement (`${PORT}` can be a number),
 * a quoted one stays a string. A value can never add keys, lists or comments.
 * @throws Error when the YAML is invalid or two keys of a mapping become equal.
 */
export function parseConfigYaml(
  text: string,
  environmentProvider: (name: string) => string | undefined = (name) => process.env[name]
): unknown {
  const doc = parseDocument(text.split('\n').map(hideLineExpressions).join('\n'));
  const error = doc.errors[0];
  if (error) throw new Error(showExpressions(error.message), { cause: error });
  for (const warning of doc.warnings) process.emitWarning(showExpressions(warning.message));

  visit(doc, {
    Scalar(_key, node) {
      if (typeof node.value !== 'string') return;
      const value = node.value.replace(SHIFTED_EXPRESSION, (expression) =>
        interpolateEnvVars(showExpressions(expression), environmentProvider)
      );
      if (value === node.value) return;
      node.value =
        node.type === 'PLAIN' && node.tag !== STRING_TAG
          ? resolvePlainScalar(doc, value.trim())
          : value;
    },
  });
  visit(doc, {
    Map(_key, node) {
      const names = new Set<unknown>();
      for (const { key } of node.items.filter(isPair)) {
        if (!isScalar(key)) continue;
        if (names.has(key.value)) {
          throw new Error(`Map keys must be unique: "${String(key.value)}" is defined twice`);
        }
        names.add(key.value);
      }
    },
  });
  return doc.toJS() as unknown;
}
