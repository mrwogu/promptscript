/**
 * The reason of a YAML error without any text of the file. The messages of the
 * `yaml` library quote the source in many places, so none is passed on: only a
 * text from the lists below.
 */

/** The messages of `yaml` about one of its two flow collections. */
const FLOW_REASONS: readonly string[] = ['flow map', 'flow sequence'].flatMap((name) => [
  `Missing , between ${name} items`,
  `Missing , or : between ${name} items`,
  `Missing space after : in ${name}`,
  `Unexpected , in ${name}`,
  `Unexpected empty item in ${name}`,
]);

/** Messages of `yaml` which hold no source text before the end of the prefix. */
const KNOWN_REASONS: readonly string[] = [
  ...FLOW_REASONS,
  'Flow map must end with a }',
  'Flow sequence must end with a ]',
  'Flow map in block collection must be sufficiently indented and end with a }',
  'Flow sequence in block collection must be sufficiently indented and end with a ]',
  'A block sequence may not be used as an implicit map key',
  'A node can have at most one anchor',
  'A node can have at most one tag',
  'Alias cannot be an empty string',
  'Alias ending in : is ambiguous',
  'Alias resolution is disabled',
  'All mapping items must start at the same column',
  'All sequence items must start at the same column',
  'An alias node must not specify any properties',
  'Anchor cannot be an empty string',
  'Anchor ending in : is ambiguous',
  'Anchor must not contain whitespace or control characters',
  'Block collection cannot start on same line with directives-end marker',
  'Block scalar header includes extra characters',
  'Block scalar header not found',
  'Block scalar lines must not be less indented than their explicit indentation indicator',
  'Block scalar lines must not be less indented than their first line',
  'Block scalar values in collections must be indented',
  'Block scalars with more-indented leading empty lines must use an explicit indentation indicator',
  'Comments must be separated from other tokens by white space characters',
  'Could not resolve tag',
  'Excessive alias count indicates a resource exhaustion attack',
  'Flow end indicator should be more indented than parent',
  'Implicit keys need to be on a single line',
  'Implicit keys of flow sequence pairs need to be on a single line',
  'Implicit map keys need to be followed by map values',
  'Invalid escape sequence',
  'Map comment with trailing content',
  'Map keys must be unique',
  'Merge sources must be maps or map aliases',
  "Missing closing 'quote",
  'Missing closing "quote',
  'Missing directives-end indicator line',
  'Missing directives-end/doc-start indicator line',
  'Missing newline after block sequence props',
  'Nested mappings are not allowed in compact mappings',
  'Not a valid tag',
  'Not a YAML token',
  'Plain value cannot start with directive indicator character %',
  'Plain value cannot start with reserved character @',
  'Plain value cannot start with reserved character `',
  'Ordered maps must not include duplicate keys',
  'Sequence item without - indicator',
  'Set items must all have null values',
  'Tabs are not allowed as indentation',
  'Tags and anchors must be separated from the next token by white space',
  'Unexpected doc-end without preceding document',
  'Unknown directive',
  'Unresolved alias (the anchor must be set before the alias)',
  'Unresolved alias',
  'Unresolved plain scalar',
  'Unresolved tag',
  'Unsupported YAML version',
  "Verbatim tags aren't resolved",
  'With stringKeys, all keys must be strings',
];

/** One reason for each error code, for the messages which are not listed. */
const CODE_REASONS: ReadonlyMap<string, string> = new Map([
  ['ALIAS_PROPS', 'An alias cannot have an anchor or a tag'],
  ['BAD_ALIAS', 'An alias is not valid'],
  ['BAD_COLLECTION_TYPE', 'A tag does not fit its collection'],
  ['BAD_DIRECTIVE', 'A directive is not valid'],
  ['BAD_DQ_ESCAPE', 'Invalid escape sequence'],
  ['BAD_INDENT', 'The indentation is not valid'],
  ['BAD_PROP_ORDER', 'An anchor or a tag is in the wrong place'],
  ['BAD_SCALAR_START', 'A plain value cannot start with this character'],
  ['BLOCK_AS_IMPLICIT_KEY', 'A block collection cannot be a key on the same line'],
  ['BLOCK_IN_FLOW', 'A block collection cannot be inside a flow collection'],
  ['DUPLICATE_KEY', 'Map keys must be unique'],
  ['IMPOSSIBLE', 'the YAML syntax is not valid'],
  ['KEY_OVER_1024_CHARS', 'A key is longer than 1024 characters'],
  ['MISSING_CHAR', 'A character is missing'],
  ['MULTILINE_IMPLICIT_KEY', 'A key must be on one line'],
  ['MULTIPLE_ANCHORS', 'A node can have one anchor'],
  ['MULTIPLE_DOCS', 'The source holds more than one document'],
  ['MULTIPLE_TAGS', 'A node can have one tag'],
  ['NON_STRING_KEY', 'A key must be a string'],
  ['RESOURCE_EXHAUSTION', 'The document is too large or too deeply nested'],
  ['TAB_AS_INDENT', 'Tabs cannot be used as indentation'],
  ['TAG_RESOLVE_FAILED', 'A tag cannot be read'],
  ['UNEXPECTED_TOKEN', 'A character or a value is not expected here'],
]);

/**
 * The reason of a YAML error or warning and its place, without the quoted source.
 * @param place - Used when the error has no position of its own.
 */
export function describeYamlError(error: unknown, place?: string): string {
  const { message, code, linePos } = error as {
    message: string;
    code?: string;
    linePos?: [{ line: number; col: number }];
  };
  // A `${VAR}` of the config is the name of a variable, not a value, so it may stay
  const variable = /: \$\{[A-Za-z_]\w*\}$/.exec(message)?.[0] ?? '';
  const text =
    KNOWN_REASONS.find((known) => message.startsWith(known)) ??
    CODE_REASONS.get(code ?? '') ??
    'the YAML syntax is not valid';
  const reason = `${text}${variable}`;
  const start = linePos?.[0];
  const where = start ? `at line ${start.line}, column ${start.col}` : place;
  return where ? `${reason} ${where}` : reason;
}
