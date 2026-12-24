import { ResolveError } from './errors/resolve.js';
import type {
  BlockContent,
  MixedContent,
  ObjectContent,
  SourceLocation,
  TextContent,
  Value,
} from './types/index.js';
import { authoredFields, isNodeOfType, isReplacedByFields } from './utils/content-nodes.js';
import {
  addFieldsToText,
  deepClone,
  deepMerge,
  isTextContent,
  repositionNode,
  splitTextFields,
} from './utils/merge.js';
import { textField } from './utils/text-field.js';

/**
 * A field of a value which a path names.
 *
 * @internal Shared by the resolvers.
 */
export interface ValueStep {
  /** The value there now, undefined when there is none. */
  readonly existing: Value | undefined;
  /** The value around the field, with `next` in the field. */
  readonly write: (next: Value) => Value;
}

/** What a path step does with a text which gets a field. */
export type FieldsOnText = 'keep-text' | 'replace-text';

/** The step `text`: the text itself, which stays a text. */
function textStep(
  text: TextContent,
  source: SourceLocation,
  write: (next: TextContent) => Value
): ValueStep {
  return {
    existing: text,
    write: (next) => {
      if (typeof next === 'string') return write({ type: 'TextContent', value: next, loc: source });
      if (isTextContent(next)) return write(next);
      throw new ResolveError(
        'The step "text" is the text of the value, so it can only be written with text. ' +
          'Write fields to the value itself.',
        source
      );
    },
  };
}

/**
 * Find the field `key` of a value for a path. A value with a text and fields has the fields of
 * the author, and `text` for its text when no field has this name. A text has `text` and `value`
 * for its text, and any other name is a new field next to it. A new
 * field takes the place of a placeholder or a type name.
 *
 * @internal Shared by the resolvers and by `@override`.
 */
export function stepIntoValue(
  target: Value,
  key: string,
  source: SourceLocation,
  onText: FieldsOnText = 'keep-text'
): ValueStep {
  if (isReplacedByFields(target, [key])) {
    return { existing: undefined, write: (next) => ({ [key]: next }) };
  }
  if (isNodeOfType(target, 'MixedContent') || isNodeOfType(target, 'ObjectContent')) {
    const node: MixedContent | ObjectContent = target;
    const { properties } = node;
    const isField = Object.hasOwn(properties, key);
    if (!isField && key === 'text' && node.type === 'MixedContent' && node.text) {
      return textStep(node.text, source, (text) => ({ ...node, text }) as unknown as Value);
    }
    return {
      existing: isField ? properties[key] : undefined,
      write: (next) =>
        ({ ...node, properties: { ...properties, [key]: next } }) as unknown as Value,
    };
  }

  if (isNodeOfType(target, 'TextContent') && key !== 'value') {
    if (key === 'text') return textStep(target, source, (text) => text);
    return {
      existing: undefined,
      write: (next) =>
        onText === 'replace-text'
          ? { [key]: next }
          : (addFieldsToText(target, { [key]: next }, source) as unknown as Value),
    };
  }

  const fields = target as Record<string, Value>;
  return {
    existing: Object.hasOwn(fields, key) ? fields[key] : undefined,
    write: (next) => repositionNode(fields, { ...fields, [key]: next }, source),
  };
}

/**
 * Merge the fields of an `@extend` into the fields of a block or a value. A field with a `!`
 * replaces the old value. A text keeps its text and gets the fields next to it.
 *
 * @param replacementKeys - The names with a `!`
 * @internal Shared by the resolvers.
 */
export function mergeExtendFields(
  target: Record<string, Value>,
  ext: Record<string, Value>,
  replacementKeys: ReadonlySet<string>,
  source: SourceLocation
): Record<string, Value> {
  if (isReplacedByFields(target, Object.keys(ext))) {
    return mergeExtendFields({}, ext, replacementKeys, source);
  }
  if (isTextContent(target)) {
    const { own, fields } = splitTextFields(ext);
    if (Object.keys(fields).length > 0) {
      const text = mergeExtendFields(target, own, replacementKeys, source);
      const checked = deepMerge({}, fields, { childLoc: source });
      const mixed = addFieldsToText(text as unknown as TextContent, checked, source);
      return mixed as unknown as Record<string, Value>;
    }
  }

  // A replaced field does not merge with the old value. It keeps its place.
  const base = { ...target };
  for (const key of replacementKeys) {
    if (Object.hasOwn(ext, key) && Object.hasOwn(base, key)) {
      base[key] = null;
    }
  }
  const merged = deepMerge(base, ext, { childLoc: source });
  for (const key of replacementKeys) {
    if (Object.hasOwn(ext, key)) merged[key] = deepClone(ext[key]!);
  }
  return repositionNode(target, merged, source);
}

/** The texts which each target reads as one text, as paths below a block. `*` is any name. */
interface TextPlaces {
  /** Never an object, so no object takes the place of the text either. */
  readonly texts: readonly string[];
  /** An object can take the place of the text, but cannot be next to it. */
  readonly textsOrObjects?: readonly string[];
}

const BODY = ['*', '*.description', '*.content', '*.prompt'];
const COMMAND: TextPlaces = {
  texts: [...BODY, '*.argumentHint', '*.agent', '*.model', '*.allowedTools'],
};
const AGENT_TEXTS = [
  'description',
  'content',
  'prompt',
  'model',
  'specModel',
  'permissionMode',
  'memory',
  'reasoningEffort',
  'specReasoningEffort',
  'sandboxMode',
];
const AGENT_LISTS = ['tools', 'disallowedTools', 'skills', 'mcpServers'];
const agentPlaces = (names: readonly string[]): string[] =>
  ['*.', '*.targets.*.'].flatMap((prefix) => names.map((name) => prefix + name));

/**
 * By block: the fields which a formatter or a rule reads as one text. Fields next to such a text
 * would remove it from an output. Every other value can be a text with fields.
 */
const TEXT_PLACES: ReadonlyMap<string, TextPlaces> = new Map<string, TextPlaces>([
  [
    'agents',
    { texts: ['*', ...agentPlaces(AGENT_TEXTS)], textsOrObjects: agentPlaces(AGENT_LISTS) },
  ],
  [
    'skills',
    {
      texts: [
        ...BODY,
        '*.argumentHint',
        '*.agent',
        '*.model',
        ...['input', 'output', 'description'].map((name) => `*.examples.*.${name}`),
      ],
    },
  ],
  ['shortcuts', COMMAND],
  ['commands', COMMAND],
  ['guards', { texts: [...BODY, '*.excludeAgent'] }],
  ['workflows', { texts: BODY }],
  ['examples', { texts: ['*', '*.input', '*.output', '*.description'] }],
  [
    'prompts',
    { texts: ['*', '*.description', '*.system', '*.user', '*.owner', '*.domain', '*.risk'] },
  ],
  [
    'context',
    {
      texts: [],
      textsOrObjects: [
        'techStack',
        'tech-stack',
        'languages',
        'frameworks',
        'runtime',
        'architecture',
        'techStack.*',
        'tech-stack.*',
        'monorepo',
        'monorepo.tool',
        'monorepo.packageManager',
        'diagrams.tool',
      ],
    },
  ],
  [
    'standards',
    {
      texts: [],
      textsOrObjects: [
        'git.format',
        'git.maxSubjectLength',
        'git.reference',
        'diagrams.format',
        'diagrams.example',
        'naming.files',
        'testing.framework',
        'testing.coverage',
        'testing.pattern',
        'code.languages',
        'code.frameworks',
        'code.testing',
        ...['verifyBefore', 'verifyAfter', 'codeExamples'].map((name) => `documentation.${name}`),
      ],
    },
  ],
]);

/**
 * By block: the places which a formatter or a rule reads only as a string. `*` is any name, and
 * `**` is any path. A text written there by path is a string, so it is read.
 */
const STRING_PLACES: ReadonlyMap<string, readonly string[]> = new Map([
  ['hooks', ['**']],
  ['mcpServers', ['**']],
  ['plugins', ['**']],
  ['agents', ['*', ...agentPlaces(['model', 'specModel', 'isolation'])]],
  [
    'skills',
    ['*.model', '*.context', ...['inputs', 'outputs', 'params'].map((name) => `*.${name}.*.type`)],
  ],
  ['shortcuts', ['*.mode', '*.workflow', '*.steps']],
  ['commands', ['*.mode', '*.workflow', '*.steps']],
  ['guards', ['activation', 'globs', 'glob', 'files']],
]);

/** Whether the value at `path` of a block is read only as a string. */
function isStringPlace(blockName: string, path: readonly string[]): boolean {
  return (STRING_PLACES.get(blockName) ?? []).some((place) => {
    if (place === '**') return true;
    const steps = place.split('.');
    return (
      steps.length === path.length && steps.every((step, i) => step === '*' || step === path[i])
    );
  });
}

/** Turn the new text at `path` into a string. A text which was there before stays a text. */
function withString(before: unknown, after: Value, path: readonly string[]): Value {
  const [name, ...rest] = path;
  if (name === undefined) {
    const isNew = !isTextContent(before) && !isNodeOfType(before, 'MixedContent');
    return isNew && isTextContent(after) ? after.value : after;
  }
  const [old, fields] = [authoredFields(before) ?? {}, authoredFields(after) ?? {}];
  if (!Object.hasOwn(fields, name)) return after;
  const next = withString(Object.hasOwn(old, name) ? old[name] : undefined, fields[name]!, rest);
  const written = { ...fields, [name]: next };
  const isNode = isNodeOfType(after, 'MixedContent') || isNodeOfType(after, 'ObjectContent');
  return isNode ? ({ ...(after as object), properties: written } as unknown as Value) : written;
}

/**
 * The content of a block after an `@extend` with a path. A text stays a text, so the next
 * `@extend` can add fields to it or append text. Only where a text is read as a string, such as
 * in `@hooks`, a new text is a string.
 *
 * @internal Shared by the resolvers.
 */
export function keepStringAtPath(
  blockName: string,
  path: readonly string[],
  before: BlockContent,
  after: BlockContent
): BlockContent {
  if (!isStringPlace(blockName, path)) return after;
  return withString(before, after as unknown as Value, path) as unknown as BlockContent;
}

/** Whether a text got fields, or a new text has some. An object has no text to lose. */
function hasLostText(before: Value | undefined, after: Value | undefined): boolean {
  if (isNodeOfType(after, 'MixedContent')) return !isNodeOfType(before, 'MixedContent');
  const fields = authoredFields(after);
  return textField(before) !== undefined && fields !== undefined && Object.keys(fields).length > 0;
}

type TextCheck = (before: Value | undefined, after: Value | undefined) => boolean;

/** The path of the first value at `place` for which `isLost` holds. */
function findText(
  place: readonly string[],
  before: unknown,
  after: unknown,
  isLost: TextCheck
): string[] | undefined {
  const [step, ...rest] = place;
  const [base, written] = [authoredFields(before) ?? {}, authoredFields(after) ?? {}];
  for (const name of step === '*' ? Object.keys(written) : [step!]) {
    if (!Object.hasOwn(written, name)) continue;
    const [old, next] = [Object.hasOwn(base, name) ? base[name] : undefined, written[name]];
    if (rest.length === 0) {
      if (isLost(old, next)) return [name];
      continue;
    }
    const below = findText(rest, old, next, isLost);
    if (below) return [name, ...below];
  }
  return undefined;
}

/**
 * The error for the text at `path`, with where it is and what to do.
 *
 * @param canBeObject - Whether an object can take the place of the text
 */
function textError(
  blockName: string,
  path: readonly string[],
  canBeObject: boolean,
  source: SourceLocation
): Error {
  const [field, owner, group, entry] = [...path].reverse();
  const where = entry === undefined ? `@${blockName}` : `the ${group} of "${entry}"`;
  const what = owner === undefined ? `"${field}"` : `${field} of "${owner}"`;
  if (canBeObject) {
    return new ResolveError(
      `The ${what} in ${where} cannot be a text with fields. ` +
        `Write "${field}!" to replace the text with the fields.`,
      source
    );
  }
  const hint =
    owner === undefined
      ? 'Write the entry as an object, with the text as a field.'
      : `Write the fields to "${owner}" itself.`;
  return new ResolveError(
    `The ${owner === undefined ? 'entry ' : ''}${what} in ${where} can only be text, ` +
      `so it cannot have fields. ${hint}`,
    source
  );
}

/**
 * Refuse an `@extend` which writes fields where an output has only a text, such as
 * `agents.reviewer.content`, the input of an example or a shortcut which is a text. The text
 * or the fields would be lost.
 *
 * @throws ResolveError when a text got fields
 * @internal Shared by the resolvers.
 */
export function assertEntryTexts(
  blockName: string,
  before: BlockContent,
  after: BlockContent,
  source: SourceLocation
): void {
  const places = TEXT_PLACES.get(blockName);
  if (!places) return;
  const isNextToText: TextCheck = (old, next) =>
    isTextContent(old) && isNodeOfType(next, 'MixedContent');
  // An entry which is a text can become an object with a `!`, which a skill cannot have
  const isLostEntry: TextCheck =
    blockName === 'skills'
      ? (old, next) => isTextContent(old) && hasLostText(old, next)
      : isNextToText;
  const check = (place: string, isLost: TextCheck, canBeObject = false): void => {
    const path = findText(place.split('.'), before, after, isLost);
    if (path) throw textError(blockName, path, canBeObject, source);
  };

  for (const place of places.texts) check(place, place === '*' ? isLostEntry : hasLostText);
  for (const place of places.textsOrObjects ?? []) check(place, isNextToText, true);
}
