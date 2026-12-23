import {
  isAlias,
  isCollection,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  visit,
  type Document,
  type Node,
  type Scalar,
  type Schema,
  type visitorFn,
} from 'yaml';
import { interpolateEnvVars } from '@promptscript/core';
import { describeYamlError, positionAt, unresolvedAliasPlace } from '../utils/yaml.js';

type EnvironmentProvider = (name: string) => string | undefined;

/**
 * While the YAML is parsed, the ASCII characters of each expression that takes its value from
 * the environment are moved to private use code points. The parser then sees an opaque word of
 * the same length: a value can never act as YAML syntax and `[${VAR}]` stays valid.
 * A default is text of the config file, so it takes the place of its expression before parsing.
 */
const SHIFT = 0xe100;
const SHIFTED = /[\uE109\uE120-\uE17E]/g;
const SHIFTED_EXPRESSION = /\uE124\uE17B[^\uE17D]*\uE17D/g;
const TYPED_TAGS = new Set(
  ['bool', 'float', 'int', 'null'].map((name) => `tag:yaml.org,2002:${name}`)
);
const YAML_BLANKS = ' \t\r\n';

function hideExpression(expression: string): string {
  return expression.replace(/[\t -~]/g, (char) =>
    String.fromCodePoint(Number(char.codePointAt(0)) + SHIFT)
  );
}

function showExpressions(text: string): string {
  return text.replace(SHIFTED, (char) => String.fromCodePoint(Number(char.codePointAt(0)) - SHIFT));
}

/** Prepare the `${VAR}` and `${VAR:-default}` expressions of one line; an expression never spans lines. */
function hideLineExpressions(line: string, environment: EnvironmentProvider): string {
  const head = /\$\{([A-Za-z_]\w*)(\}|:-)/g;
  let result = '';
  let cursor = 0;
  for (let match = head.exec(line); match; match = head.exec(line)) {
    const [opening, name, delimiter] = match;
    const end = delimiter === '}' ? head.lastIndex : line.indexOf('}', head.lastIndex) + 1;
    if (end === 0) break;
    const fallback = delimiter === '}' ? '' : line.slice(match.index + opening.length, end - 1);
    // An empty default stays hidden, so it is handled like an empty value.
    const useFallback = fallback !== '' && environment(String(name)) === undefined;
    result +=
      line.slice(cursor, match.index) +
      (useFallback ? fallback : hideExpression(line.slice(match.index, end)));
    cursor = end;
    head.lastIndex = end;
  }
  return result + line.slice(cursor);
}

/** Trim what YAML treats as blank; a BOM or a no-break space is part of the value. */
function trimBlanks(text: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && YAML_BLANKS.includes(text.charAt(start))) start++;
  while (end > start && YAML_BLANKS.includes(text.charAt(end - 1))) end--;
  return text.slice(start, end);
}

/** Type a plain (unquoted) value the way the YAML parser does: null, boolean, number or string. */
function resolvePlainScalar(doc: Document, text: string): unknown {
  for (const tag of (doc.schema as Schema).tags) {
    if (tag.default !== true || !('test' in tag) || !tag.test?.test(text)) continue;
    const resolved: unknown = tag.resolve(text, () => undefined, {});
    return isScalar(resolved) ? resolved.value : resolved;
  }
  return text;
}

/**
 * Put the environment values into one scalar. An unquoted item of a flow list that ends up
 * empty is removed, so `[a, ${UNSET}]` is a list with one item.
 */
function replaceScalar(
  doc: Document,
  node: Scalar,
  parent: unknown,
  environment: EnvironmentProvider
): symbol | undefined {
  if (typeof node.value !== 'string') return undefined;
  const value = node.value.replace(SHIFTED_EXPRESSION, (expression) =>
    interpolateEnvVars(showExpressions(expression), environment)
  );
  if (value === node.value) return undefined;
  if (node.type !== 'PLAIN') {
    node.value = value;
    return undefined;
  }
  const trimmed = trimBlanks(value);
  if (trimmed === '' && !node.tag && isSeq(parent) && parent.flow) return visit.REMOVE;
  node.value = !node.tag || TYPED_TAGS.has(node.tag) ? resolvePlainScalar(doc, trimmed) : trimmed;
  return undefined;
}

/** Two keys can become equal only after the replacement, so the parser cannot see it. */
function assertUniqueKeys(source: string): visitorFn<unknown> {
  return (_key, node) => {
    const names = new Set<unknown>();
    const items = (node as { items: unknown[] }).items;
    for (const { key } of items.filter(isPair)) {
      if (!isScalar(key)) continue;
      if (names.has(key.value)) {
        // The name can be a value of the environment, so only the place is reported
        const place = positionAt(source, key.range?.[0] ?? 0);
        throw new Error(`Map keys must be unique: a key is defined twice ${place}`);
      }
      names.add(key.value);
    }
  };
}

/**
 * `toJS` turns such a key into text and prints that text in a warning, so it is
 * told not to, and the place is reported here.
 */
function warnCollectionKeys(doc: Document, source: string): void {
  visit(doc, {
    Pair: (_key, pair) => {
      const key: unknown = isAlias(pair.key) ? pair.key.resolve(doc) : pair.key;
      if (!isCollection(key)) return;
      const place = positionAt(source, (pair.key as Node).range?.[0] ?? 0);
      process.emitWarning(`A key that is a map or a list is read as text ${place}`);
    },
  });
}

function toValue(doc: Document, source: string): unknown {
  let failure: Error;
  try {
    return doc.toJS() as unknown;
  } catch (error) {
    failure = error as Error;
  }
  // Thrown outside the catch: the error of `yaml` can quote the file, so it is no cause
  const shown = { message: showExpressions(failure.message) };
  throw new Error(describeYamlError(shown, unresolvedAliasPlace(doc, source)));
}

/**
 * Parse config YAML and replace `${VAR}` and `${VAR:-default}` in its scalars, keys included.
 * An unquoted value keeps its YAML type after the replacement (`${PORT}` can be a number),
 * a quoted one stays a string. A value from the environment can never add keys, lists or
 * comments. A default is read as YAML.
 * @throws Error when the YAML is invalid or two keys of a mapping become equal. It gives the
 * reason and the place, and no text of the file.
 */
export function parseConfigYaml(
  text: string,
  environmentProvider: EnvironmentProvider = (name) => process.env[name]
): unknown {
  const source = text
    .split('\n')
    .map((line) => hideLineExpressions(line, environmentProvider))
    .join('\n');
  const doc = parseDocument(source, { logLevel: 'error' });
  const error = doc.errors[0];
  if (error) throw new Error(describeYamlError(error));
  for (const warning of doc.warnings) process.emitWarning(describeYamlError(warning));

  visit(doc, {
    Scalar: (_key, node, path) => replaceScalar(doc, node, path.at(-1), environmentProvider),
  });
  visit(doc, { Map: assertUniqueKeys(source) });
  warnCollectionKeys(doc, source);
  return toValue(doc, source);
}
