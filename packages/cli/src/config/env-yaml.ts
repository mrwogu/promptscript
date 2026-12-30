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
import { isTargetEntry, structuredShape } from './structured-keys.js';
import { recordVariables, VariableUse, type ConfigVariables } from './config-variables.js';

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
  environment: EnvironmentProvider,
  uses: Map<Scalar, VariableUse>
): symbol | undefined {
  if (typeof node.value !== 'string') return undefined;
  const source = showExpressions(node.value);
  const variables: string[] = [];
  const value = node.value.replace(SHIFTED_EXPRESSION, (expression) =>
    interpolateEnvVars(showExpressions(expression), (name) => {
      const found = environment(name);
      if (found) variables.push(name);
      return found;
    })
  );
  if (value === node.value) return undefined;
  if (variables.length > 0) uses.set(node, new VariableUse(variables, source));
  if (node.type !== 'PLAIN') {
    node.value = value;
    return undefined;
  }
  const trimmed = trimBlanks(value);
  if (trimmed === '' && !node.tag && isSeq(parent) && parent.flow) return visit.REMOVE;
  node.value = !node.tag || TYPED_TAGS.has(node.tag) ? resolvePlainScalar(doc, trimmed) : trimmed;
  return undefined;
}

/** The first variable whose value goes into a scalar. */
function variableName(node: Scalar): string | undefined {
  if (typeof node.value !== 'string') return undefined;
  const expression = node.value.match(SHIFTED_EXPRESSION)?.[0];
  return expression && /[A-Za-z_]\w*/.exec(showExpressions(expression))?.[0];
}

/** The scalars which got a value of the environment, with the name of the variable. */
type VariableNames = Map<unknown, string>;

/** The keys which lead to a value, with `*` for a list item. */
function keyPath(ancestors: readonly unknown[]): string[] {
  const keys: string[] = [];
  for (const node of ancestors) {
    if (isSeq(node)) keys.push('*');
    else if (isPair(node)) keys.push(isScalar(node.key) ? String(node.key.value) : '*');
  }
  return keys;
}

/** The same keys for a message. A key from the environment can be a secret. */
function printableKey(ancestors: readonly unknown[], variables: VariableNames): string {
  return ancestors
    .filter(isPair)
    .map(({ key }) => (isScalar(key) && !variables.has(key) ? String(key.value) : '*'))
    .join('.');
}

/**
 * A custom target can have any name, so only what is clearly something else is refused: a list
 * or a map written as text, several lines, an address and a path.
 */
const TARGET_NAME = /^(?!\.)[^\s,:/\\[\]{}]+$/;

/** What the config needs at this place, undefined when the value of a variable can be right. */
function neededValue(path: readonly string[], key: string, value: unknown): string | undefined {
  const shape = structuredShape(path);
  if (shape && path.at(-1) === '*') return `An item of "${key}" needs a ${shape}`;
  if (shape) return `"${key}" needs a ${shape}`;
  const isName = typeof value !== 'string' || TARGET_NAME.test(value.trim());
  return isTargetEntry(path) && !isName
    ? `An item of "${key}" needs the name of one target`
    : undefined;
}

/**
 * A list or a map cannot come from a variable. Without this check some keys fail later with an
 * error that does not name the variable, and others are ignored.
 * The value can be a secret, so only the name of the variable is reported.
 * An alias of a list or a map is checked where it is used, not only where it is written.
 */
function assertNotStructured(source: string, variables: VariableNames): visitorFn<Node> {
  // The places for which a list or a map was checked, so that many aliases cost one walk
  const checked = new Map<Node, Set<string>>();
  const assertPlain: visitorFn<Node> = (position, node, ancestors) => {
    if (position === 'key') return;
    const scalar = isAlias(node) ? node.resolve(ancestors[0] as Document) : node;
    if (isAlias(node) && isCollection(scalar)) {
      const place = keyPath(ancestors).join('.');
      const places = checked.get(scalar) ?? new Set<string>();
      // An alias inside its own list has no end
      if (places.has(place) || ancestors.includes(scalar)) return;
      checked.set(scalar, places.add(place));
      const inPlace: visitorFn<Node> = (at, child, path) =>
        assertPlain(at, child, [...ancestors, ...path]);
      visit(scalar, { Scalar: inPlace, Alias: inPlace });
      return;
    }
    const name = variables.get(scalar);
    if (name === undefined || !isScalar(scalar)) return;
    if (scalar.value === null || scalar.value === '') return;
    const key = printableKey(ancestors, variables);
    const needed = neededValue(keyPath(ancestors), key, scalar.value);
    if (!needed) return;
    const place = positionAt(source, node.range?.[0] ?? 0);
    throw new Error(
      `${needed} here, but its value comes from the variable \${${name}} ${place}. ` +
        'One variable is one value and cannot hold a list or a map. ' +
        'Write the list or the map in this file and use one variable for each single value in it.'
    );
  };
  return assertPlain;
}

/** The value of the document with a {@link VariableUse} in place of each value that has one. */
function markedValue(doc: Document, source: string, uses: Map<Scalar, VariableUse>): unknown {
  visit(doc, {
    Scalar: (key, node) => {
      const use = uses.get(node);
      // A key keeps its text, unless an alias can take it as a value
      if (use && (key !== 'key' || node.anchor)) node.value = use;
    },
  });
  return toValue(doc, source);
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
 * `variables` receives which values hold variables.
 * @throws Error when the YAML is invalid, two keys of a mapping become equal, or a variable
 * stands where the config needs a list or a map. It gives the reason and the place, and no
 * text of the file.
 */
export function parseConfigYaml(
  text: string,
  environmentProvider: EnvironmentProvider = (name) => process.env[name],
  variables?: ConfigVariables
): unknown {
  const source = text
    .split('\n')
    .map((line) => hideLineExpressions(line, environmentProvider))
    .join('\n');
  const doc = parseDocument(source, { logLevel: 'error' });
  const error = doc.errors[0];
  if (error) throw new Error(describeYamlError(error));
  for (const warning of doc.warnings) process.emitWarning(describeYamlError(warning));

  const names: VariableNames = new Map();
  const uses = new Map<Scalar, VariableUse>();
  visit(doc, {
    Scalar: (_key, node, path) => {
      const name = variableName(node);
      const result = replaceScalar(doc, node, path.at(-1), environmentProvider, uses);
      if (name !== undefined) names.set(node, name);
      return result;
    },
  });
  const assertPlain = assertNotStructured(source, names);
  visit(doc, { Scalar: assertPlain, Alias: assertPlain });
  visit(doc, { Map: assertUniqueKeys(source) });
  warnCollectionKeys(doc, source);
  const value = toValue(doc, source);
  if (variables) {
    const all = new VariableUse(
      [...uses.values()].flatMap(({ names }) => names),
      '${}'
    );
    recordVariables(variables, value, markedValue(doc, source, uses), all);
  }
  return value;
}
