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
  isFixedNodeField,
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
    existing: text as unknown as Value,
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
 * @returns undefined when the author cannot write the field
 * @internal Shared by the resolvers and by `@override`.
 */
export function stepIntoValue(
  target: Value,
  key: string,
  source: SourceLocation,
  onText: FieldsOnText = 'keep-text'
): ValueStep | undefined {
  if (isReplacedByFields(target, [key])) {
    return { existing: undefined, write: (next) => ({ [key]: next }) };
  }
  if (isFixedNodeField(target, key)) return undefined;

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
    if (key === 'text') return textStep(target, source, (text) => text as unknown as Value);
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
    if (Object.hasOwn(ext, key) && Object.hasOwn(base, key) && !isFixedNodeField(target, key)) {
      base[key] = null;
    }
  }
  const merged = deepMerge(base, ext, { childLoc: source });
  for (const key of replacementKeys) {
    if (isFixedNodeField(target, key)) continue;
    if (Object.hasOwn(ext, key)) merged[key] = deepClone(ext[key]!);
  }
  return repositionNode(target, merged, source);
}

const BODY_FIELDS = ['content', 'description', 'prompt'] as const;

/** The fields of an entry which an output prints as one text, by block. */
const TEXT_ENTRY_FIELDS: ReadonlyMap<string, readonly string[]> = new Map<
  string,
  readonly string[]
>([
  ['agents', BODY_FIELDS],
  ['skills', BODY_FIELDS],
  ['shortcuts', BODY_FIELDS],
  ['guards', BODY_FIELDS],
  ['examples', ['input', 'output', 'description']],
]);

/**
 * Refuse an `@extend` which writes fields where an output has only a text, such as
 * `agents.reviewer.content` or a shortcut which is a text. The fields would be lost.
 *
 * @throws ResolveError when a text of the base got fields
 * @internal Shared by the resolvers.
 */
export function assertEntryTexts(
  blockName: string,
  before: BlockContent,
  after: BlockContent,
  source: SourceLocation
): void {
  const names = TEXT_ENTRY_FIELDS.get(blockName);
  if (!names) return;
  const entries = authoredFields(before) ?? {};
  const written = authoredFields(after) ?? {};
  const refuse = (what: string, hint: string): never => {
    const message = `${what} in @${blockName} can only be text, so it cannot have fields. ${hint}`;
    throw new ResolveError(message, source);
  };

  for (const [name, entry] of Object.entries(entries)) {
    const next = Object.hasOwn(written, name) ? written[name] : undefined;
    if (isTextContent(entry) && isNodeOfType(next, 'MixedContent')) {
      refuse(`The entry "${name}"`, 'Write the entry as an object, with the text as a field.');
    }
    const [base, fields] = [authoredFields(entry), authoredFields(next)];
    const field = names.find(
      (key) => textField(base?.[key]) !== undefined && authoredFields(fields?.[key]) !== undefined
    );
    if (field) refuse(`The ${field} of "${name}"`, `Write the fields to "${name}" itself.`);
  }
}
