import { authoredFields, isNodeOfType } from './utils/content-nodes.js';
import type {
  ArrayContent,
  ArrayElementNode,
  ArrayValueNode,
  AgentProvenance,
  Block,
  BlockBody,
  BlockContent,
  BlockEntry,
  BlockInput,
  CanonicalBlock,
  CanonicalExtendBlock,
  CanonicalOverrideBlock,
  CanonicalProgram,
  DeepReadonly,
  ExtendBlock,
  FieldEntry,
  InheritDeclaration,
  InlineUseDeclaration,
  ListEntry,
  MetaBlock,
  MixedContent,
  ObjectContent,
  ObjectFieldNode,
  ObjectValueNode,
  OverrideBlock,
  OverrideReplacement,
  Program,
  ProgramInput,
  ProgramOperation,
  ReplaceModifier,
  ScalarValueNode,
  SourceLocation,
  TemplateExpression,
  TemplateValueNode,
  TextContent,
  TextEntry,
  TextValueNode,
  TypeExpression,
  TypeExpressionValueNode,
  UseDeclaration,
  Value,
  ValueNode,
} from './types/index.js';
import { OTHER_PLACES, TEXT_PARTS } from './types/source.js';
import type { SyntaxFeatureUsage } from './syntax-versions.js';
import { deepClone, equalityKey, itemsPartIndex } from './utils/index.js';
import { deduplicateArray } from './utils/merge.js';
import { isFilledMap } from './utils/items-list.js';
import { isSourceLocation } from './utils/source-location.js';
import { selectPresentationEntries } from './presentation.js';
import { hasPhaseParts } from './skill-phase.js';

export { isSourceLocation };

/**
 * Content type of a legacy block projection. It is part of the compatibility
 * projection and may be removed in a later major version.
 */
export type LegacyContentType = BlockContent['type'];

export interface BlockBodyOptions {
  readonly projection?: LegacyContentType;
  readonly text?: DeepReadonly<TextContent>;
}

export interface CanonicalProgramOptions {
  readonly meta?: DeepReadonly<MetaBlock>;
  readonly operations: readonly ProgramOperation[];
  readonly agentProvenance?: readonly DeepReadonly<AgentProvenance>[];
  readonly syntaxFeatures?: readonly DeepReadonly<SyntaxFeatureUsage>[];
  readonly loc: SourceLocation;
}

/**
 * Options for the legacy projection. It is part of the compatibility
 * projection and may be removed in a later major version.
 */
export interface LegacyProjectionOptions {
  readonly preserveCanonicalBody?: boolean;
}

function deepFreeze<T>(value: T): DeepReadonly<T> {
  if (value === null || typeof value !== 'object' || Object.isFrozen(value)) {
    return value as DeepReadonly<T>;
  }

  for (const child of Object.values(value)) {
    deepFreeze(child);
  }
  return Object.freeze(value) as DeepReadonly<T>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedKeys = new Set(allowed);
  return Object.keys(value).every((key) => allowedKeys.has(key));
}

function valueLocation(value: Value, fallback: SourceLocation): SourceLocation {
  if (isRecord(value) && isSourceLocation(value['loc'])) {
    return deepClone(value['loc']);
  }
  return deepClone(fallback);
}

function isTextContent(value: Value): value is TextContent {
  return (
    isRecord(value) &&
    value['type'] === 'TextContent' &&
    typeof value['value'] === 'string' &&
    isSourceLocation(value['loc']) &&
    hasOnlyKeys(value, ['type', 'value', 'loc'])
  );
}

function isTemplateExpression(value: Value): value is TemplateExpression {
  return (
    isRecord(value) &&
    value['type'] === 'TemplateExpression' &&
    typeof value['name'] === 'string' &&
    isSourceLocation(value['loc']) &&
    hasOnlyKeys(value, ['type', 'name', 'loc'])
  );
}

function isTypeExpression(value: Value): value is TypeExpression {
  return (
    isRecord(value) &&
    value['type'] === 'TypeExpression' &&
    typeof value['kind'] === 'string' &&
    ['range', 'enum', 'list', 'string', 'number', 'boolean'].includes(value['kind']) &&
    isSourceLocation(value['loc']) &&
    hasOnlyKeys(value, ['type', 'kind', 'params', 'constraints', 'loc'])
  );
}

export function createValueNode(value: Value, fallbackLoc: SourceLocation): ValueNode {
  const loc = valueLocation(value, fallbackLoc);

  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value === null
  ) {
    return deepFreeze<ScalarValueNode>({
      type: 'ScalarValueNode',
      value,
      loc,
    });
  }

  if (Array.isArray(value)) {
    const elements = value.map<ArrayElementNode>((item) => {
      const itemLoc = valueLocation(item, fallbackLoc);
      return {
        type: 'ArrayElementNode',
        value: createValueNode(item, itemLoc),
        loc: itemLoc,
      };
    });
    return deepFreeze<ArrayValueNode>({
      type: 'ArrayValueNode',
      elements,
      loc,
    });
  }

  if (isTextContent(value)) {
    return deepFreeze<TextValueNode>({
      type: 'TextValueNode',
      value: value.value,
      loc,
    });
  }

  if (isTemplateExpression(value)) {
    return deepFreeze<TemplateValueNode>({
      type: 'TemplateValueNode',
      name: value.name,
      loc,
    });
  }

  if (isTypeExpression(value)) {
    return deepFreeze<TypeExpressionValueNode>({
      type: 'TypeExpressionValueNode',
      expression: deepClone(value),
      loc,
    });
  }

  return createObjectNode(value, fallbackLoc, loc);
}

function createObjectNode(
  record: Record<string, Value>,
  fallbackLoc: SourceLocation,
  loc: SourceLocation
): ObjectValueNode {
  const fields = Object.entries(record).map<ObjectFieldNode>(([name, item]) => {
    // The keys of mixed content properties are fields, so `loc` there is not a position.
    if (name === 'properties' && isNodeOfType(record, 'MixedContent') && isRecord(item)) {
      const value = createObjectNode(item, loc, loc);
      return { type: 'ObjectFieldNode', name, value, loc };
    }
    const itemLoc = valueLocation(item, fallbackLoc);
    return {
      type: 'ObjectFieldNode',
      name,
      value: createValueNode(item, itemLoc),
      loc: itemLoc,
    };
  });
  return deepFreeze<ObjectValueNode>({
    type: 'ObjectValueNode',
    fields,
    loc,
  });
}

export function valueNodeToValue(node: ValueNode): Value {
  switch (node.type) {
    case 'ScalarValueNode':
      return node.value;
    case 'TextValueNode':
      return {
        type: 'TextContent',
        value: node.value,
        loc: deepClone(node.loc),
      };
    case 'TemplateValueNode':
      return {
        type: 'TemplateExpression',
        name: node.name,
        loc: deepClone(node.loc),
      } satisfies TemplateExpression;
    case 'TypeExpressionValueNode':
      return deepClone(node.expression) as TypeExpression;
    case 'ArrayValueNode':
      return node.elements.map((element) => valueNodeToValue(element.value));
    case 'ObjectValueNode': {
      const result: Record<string, Value> = {};
      for (const field of node.fields) {
        result[field.name] = valueNodeToValue(field.value);
      }
      return result;
    }
  }
}

function inferBodyShape(entries: readonly BlockEntry[]): BlockBody['shape'] {
  const hasText = entries.some((entry) => entry.type === 'TextEntry');
  const hasFields = entries.some(
    (entry) => entry.type === 'FieldEntry' || entry.type === 'InlineUseEntry'
  );
  const hasList = entries.some((entry) => entry.type === 'ListEntry');
  const categories = Number(hasText) + Number(hasFields) + Number(hasList);

  if (categories > 1) return 'mixed';
  if (hasText) return 'text';
  if (hasList) return 'array';
  return 'object';
}

export function createBlockBody(
  entries: readonly BlockEntry[],
  loc: SourceLocation,
  options: BlockBodyOptions = {}
): BlockBody {
  const body = {
    type: 'BlockBody',
    shape: inferBodyShape(entries),
    entries: deepClone(entries),
    loc: deepClone(loc),
    ...(options.projection ? { legacyProjection: options.projection } : {}),
    ...(options.text ? { legacyText: deepClone(options.text) } : {}),
  } satisfies BlockBody;
  return deepFreeze(body);
}

function getBodyProjection(body: BlockBody): LegacyContentType | undefined {
  return body.legacyProjection;
}

export function blockContentToBody(content: BlockContent): BlockBody {
  const entries: BlockEntry[] = [];

  if (content.type === 'TextContent') {
    entries.push({
      type: 'TextEntry',
      text: content.value,
      loc: deepClone(content.loc),
    });
  } else if (content.type === 'ArrayContent') {
    for (const value of content.elements) {
      const loc = valueLocation(value, content.loc);
      entries.push({
        type: 'ListEntry',
        value: createValueNode(value, loc),
        loc,
      });
    }
  } else {
    if (content.type === 'MixedContent' && content.text) {
      entries.push({
        type: 'TextEntry',
        text: content.text.value,
        loc: deepClone(content.text.loc),
      });
    }
    for (const [name, value] of Object.entries(content.properties)) {
      const loc = valueLocation(value, content.loc);
      entries.push({
        type: 'FieldEntry',
        name,
        value: createValueNode(value, loc),
        loc,
      });
    }
    for (const value of content.listItems ?? []) {
      const loc = valueLocation(value, content.loc);
      entries.push({
        type: 'ListEntry',
        value: createValueNode(value, loc),
        loc,
      });
    }
    if (content.inlineUses) {
      for (const declaration of content.inlineUses ?? []) {
        entries.push({
          type: 'InlineUseEntry',
          declaration: deepClone(declaration),
          loc: deepClone(declaration.loc),
        });
      }
    }
  }

  entries.sort((left, right) => (left.loc.offset ?? 0) - (right.loc.offset ?? 0));
  return createBlockBody(entries, content.loc, { projection: content.type });
}

function textFromEntries(entries: readonly TextEntry[]): TextContent | undefined {
  const first = entries[0];
  if (!first) return undefined;
  return {
    type: 'TextContent',
    value: entries.map((entry) => entry.text).join('\n'),
    loc: deepClone(first.loc),
  };
}

function contentText(content: BlockContent): TextContent | undefined {
  if (content.type === 'TextContent') return content;
  if (content.type === 'MixedContent') return content.text;
  return undefined;
}

export function blockBodyToContent(body: BlockBody): BlockContent {
  const textEntries = body.entries.filter(
    (entry): entry is TextEntry => entry.type === 'TextEntry'
  );
  const fieldEntries = body.entries.filter(
    (entry): entry is FieldEntry => entry.type === 'FieldEntry'
  );
  const listEntries = body.entries.filter(
    (entry): entry is ListEntry => entry.type === 'ListEntry'
  );
  const inlineUses = body.entries
    .filter((entry) => entry.type === 'InlineUseEntry')
    .map((entry) => deepClone(entry.declaration) as InlineUseDeclaration);
  const text = body.legacyText
    ? (deepClone(body.legacyText) as TextContent)
    : textFromEntries(textEntries);
  const properties: Record<string, Value> = {};
  const listItems = listEntries.map((entry) => valueNodeToValue(entry.value));

  for (const entry of fieldEntries) {
    Object.defineProperty(properties, entry.name, {
      value: valueNodeToValue(entry.value),
      enumerable: true,
      writable: true,
      configurable: true,
    });
  }

  const projection = getBodyProjection(body);
  if (projection === 'ArrayContent') {
    return {
      type: 'ArrayContent',
      elements: listItems,
      loc: deepClone(body.loc),
    } satisfies ArrayContent;
  }

  const separateListItems =
    listItems.length > 0 && Object.hasOwn(properties, 'items') ? listItems : undefined;
  if (listItems.length > 0 && !separateListItems) {
    properties['items'] = listItems;
  }

  if (
    inlineUses.length === 0 &&
    listItems.length === 0 &&
    (projection === 'TextContent' || (text && Object.keys(properties).length === 0))
  ) {
    return (
      text ?? {
        type: 'TextContent',
        value: '',
        loc: deepClone(body.loc),
      }
    );
  }

  if (text) {
    const content: MixedContent = {
      type: 'MixedContent',
      text,
      properties,
      loc: deepClone(body.loc),
    };
    if (inlineUses.length > 0) {
      content.inlineUses = inlineUses;
    }
    if (separateListItems) {
      content.listItems = separateListItems;
    }
    return content;
  }

  const content: ObjectContent = {
    type: 'ObjectContent',
    properties,
    loc: deepClone(body.loc),
  };
  if (inlineUses.length > 0) {
    content.inlineUses = inlineUses;
  }
  if (separateListItems) {
    content.listItems = separateListItems;
  }
  return content;
}

/**
 * Whether a node has the canonical form of mixed content. A map of the author has no position
 * as a field.
 *
 * @internal Used by `@override`.
 */
export function isMixedContentNode(node: ObjectValueNode): boolean {
  const field = (name: string): ValueNode | undefined =>
    node.fields.find((candidate) => candidate.name === name)?.value;
  const [type, loc] = [field('type'), field('loc')];
  return (
    type?.type === 'ScalarValueNode' &&
    type.value === 'MixedContent' &&
    field('properties')?.type === 'ObjectValueNode' &&
    loc !== undefined &&
    isSourceLocation(valueNodeToValue(loc))
  );
}

/** The elements by the index in the new list. Without it a removed one gives its place to the next. */
function keptElements(node: ArrayValueNode, value: readonly Value[]): readonly ArrayElementNode[] {
  if (value.length >= node.elements.length) return node.elements;
  const texts = node.elements.map((element) => JSON.stringify(valueNodeToValue(element.value)));
  let next = 0;
  return value.map((item, index) => {
    const found = texts.indexOf(JSON.stringify(item), next);
    if (found >= 0) next = found + 1;
    return node.elements[found >= 0 ? found : index]!;
  });
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function reconcileValueNode(node: ValueNode, value: Value): ValueNode {
  if (node.type === 'ArrayValueNode' && Array.isArray(value)) {
    const elements = keptElements(node, value);
    return deepFreeze<ArrayValueNode>({
      ...deepClone(node),
      elements: value.map((item, index) => {
        const existing = elements[index];
        if (!existing) {
          const itemNode = createValueNode(item, node.loc);
          return {
            type: 'ArrayElementNode',
            value: itemNode,
            loc: itemNode.loc,
          };
        }
        return {
          ...existing,
          value: reconcileValueNode(existing.value, item),
        };
      }),
    });
  }

  if (
    node.type === 'ObjectValueNode' &&
    isRecord(value) &&
    !isTextContent(value) &&
    !isTemplateExpression(value) &&
    !isTypeExpression(value)
  ) {
    // Text or list items turned an object into mixed content, so its fields are now
    // under `properties`. Move the node there to keep the position of each field.
    if (isNodeOfType(value, 'MixedContent') && !isMixedContentNode(node)) {
      const fields: ObjectFieldNode[] = [
        {
          type: 'ObjectFieldNode',
          name: 'type',
          value: createValueNode('MixedContent', node.loc),
          loc: node.loc,
        },
        { type: 'ObjectFieldNode', name: 'properties', value: node, loc: node.loc },
        {
          type: 'ObjectFieldNode',
          name: 'loc',
          value: createValueNode({ ...value.loc }, node.loc),
          loc: node.loc,
        },
      ];
      return reconcileValueNode({ ...node, fields }, value);
    }
    const entries = Object.entries(value) as [string, Value][];
    const values = new Map(entries);
    const lastIndexes = new Map<string, number>();
    for (const [index, field] of node.fields.entries()) {
      lastIndexes.set(field.name, index);
    }
    const fields: ObjectFieldNode[] = [];
    for (const [index, field] of node.fields.entries()) {
      const next = values.get(field.name);
      if (next === undefined && !values.has(field.name)) continue;
      fields.push(
        lastIndexes.get(field.name) === index
          ? {
              ...field,
              value: reconcileValueNode(field.value, next!),
            }
          : deepClone(field)
      );
      if (lastIndexes.get(field.name) === index) {
        values.delete(field.name);
      }
    }
    for (const [name, next] of values) {
      const nextNode = createValueNode(next, node.loc);
      fields.push({
        type: 'ObjectFieldNode',
        name,
        value: nextNode,
        loc: nextNode.loc,
      });
    }
    return deepFreeze<ObjectValueNode>({
      ...deepClone(node),
      fields,
    });
  }

  if (
    node.type === 'ScalarValueNode' &&
    (typeof value === 'string' ||
      typeof value === 'number' ||
      typeof value === 'boolean' ||
      value === null)
  ) {
    return deepFreeze<ScalarValueNode>({
      ...deepClone(node),
      value,
    });
  }
  if (node.type === 'TextValueNode' && isTextContent(value)) {
    return deepFreeze<TextValueNode>({
      ...deepClone(node),
      value: value.value,
      // A merge that writes into the value moves it, and the node moves with it.
      loc: deepClone(value.loc),
    });
  }
  if (node.type === 'TemplateValueNode' && isTemplateExpression(value)) {
    return deepFreeze<TemplateValueNode>({
      ...deepClone(node),
      name: value.name,
      loc: deepClone(value.loc),
    });
  }
  if (node.type === 'TypeExpressionValueNode' && isTypeExpression(value)) {
    return deepFreeze<TypeExpressionValueNode>({
      ...deepClone(node),
      expression: deepClone(value),
      loc: deepClone(value.loc),
    });
  }
  return createValueNode(value, node.loc);
}

/**
 * Whether a value was read from a SKILL.md for a statement in another file. Such
 * a value has no position of its own, only the one of the statement.
 */
function holdsSkillFileText(node: ValueNode): boolean {
  if (node.type === 'ObjectValueNode') {
    return node.fields.some((field) => holdsSkillFileText(field.value));
  }
  if (node.type === 'ArrayValueNode') {
    return node.elements.some((element) => holdsSkillFileText(element.value));
  }
  const parts = node.loc[TEXT_PARTS] ?? [];
  // A text composed of phases belongs to the skill which has them
  if (hasPhaseParts(parts)) return false;
  return parts.some(
    (part) => part.loc.file !== node.loc.file && /(?:^|[/\\])SKILL\.md$/.test(part.loc.file)
  );
}

/** Move such a value to the statement which now holds it. */
function moveToHolder(node: ValueNode, holder: SourceLocation): ValueNode {
  const move = <T extends { value: ValueNode; loc: SourceLocation }>(item: T): T => {
    // What a .prs file wrote keeps its position
    if (!holdsSkillFileText(item.value)) return item;
    const value = moveToHolder(item.value, holder);
    return { ...item, value, loc: value.loc };
  };
  const parts = node.loc[TEXT_PARTS];
  const others = node.loc[OTHER_PLACES];
  const loc = {
    ...deepClone(holder),
    ...(parts && { [TEXT_PARTS]: parts }),
    ...(others && { [OTHER_PLACES]: others }),
  };
  if (node.type === 'ObjectValueNode') {
    const moved = node.fields.every((field) => holdsSkillFileText(field.value));
    return { ...node, loc: moved ? loc : node.loc, fields: node.fields.map(move) };
  }
  if (node.type === 'ArrayValueNode') {
    const moved = node.elements.every((element) => holdsSkillFileText(element.value));
    return { ...node, loc: moved ? loc : node.loc, elements: node.elements.map(move) };
  }
  return { ...node, loc };
}

/**
 * After a block-form `@extend skills`, the values which an extended skill read
 * from its SKILL.md move to the extending statement. They have no statement of
 * their own, so exclusions and the external content skip follow that one.
 *
 * @internal Used by the resolver.
 */
export function moveSkillFileValues(body: BlockBody, skills: ReadonlySet<string>): BlockBody {
  return {
    ...body,
    entries: body.entries.map((entry) => {
      if (entry.type !== 'FieldEntry' || !skills.has(entry.name)) return entry;
      const skill = entry.value;
      if (skill.type !== 'ObjectValueNode') return entry;
      const fields = skill.fields.map((field) => {
        if (!holdsSkillFileText(field.value)) return field;
        const value = moveToHolder(field.value, skill.loc);
        return { ...field, value, loc: value.loc };
      });
      return { ...entry, value: { ...skill, fields } };
    }),
  };
}

/** An empty map writes nothing, so what it is written over keeps its place. */
function isEmptyMapNode(node: ValueNode): boolean {
  return node.type === 'ObjectValueNode' && node.fields.length === 0;
}

/** The node which gives a merged object its place. */
function selectObjectNode(
  base: ObjectValueNode,
  incoming: ObjectValueNode,
  precedence: 'base' | 'incoming',
  merged: readonly ObjectFieldNode[]
): ObjectValueNode {
  const isUnchanged = isEmptyMapNode(incoming) && merged.length > 0;
  return precedence === 'incoming' && !isUnchanged ? incoming : base;
}

/**
 * What an object or a text writes into a text which also has fields is moved to
 * the place which it has there: the fields of an object are fields of `properties`.
 */
function alignWithMixedContent(
  base: ValueNode | undefined,
  incoming: ValueNode | undefined,
  value: Value
): ValueNode | undefined {
  if (base?.type !== 'ObjectValueNode' || !incoming || !isNodeOfType(value, 'MixedContent')) {
    return incoming;
  }
  return mixedContentNode(incoming, value.text);
}

/** A write into a joined list, as the list which it gives. */
function alignJoinedList(
  base: ValueNode | undefined,
  incoming: ValueNode | undefined,
  value: Value,
  precedence: 'base' | 'incoming'
): ValueNode | undefined {
  if (base?.type !== 'ArrayValueNode' || !incoming || itemsPartIndex(value) < 0) return incoming;
  return joinedListNode(base, incoming, value as Value[], precedence);
}

/** @internal Used by the resolver for block composition. */
export function mergeValueNodeLocations(
  base: ValueNode | undefined,
  written: ValueNode | undefined,
  value: Value,
  precedence: 'base' | 'incoming',
  fallback: ValueNode,
  align: (
    base: ValueNode | undefined,
    incoming: ValueNode | undefined,
    value: Value
  ) => ValueNode | undefined = alignWithMixedContent
): ValueNode {
  const selectedFallback = fallback;
  const incoming = alignJoinedList(base, align(base, written, value), value, precedence);

  if (
    base?.type === 'ArrayValueNode' &&
    incoming?.type === 'ArrayValueNode' &&
    Array.isArray(value)
  ) {
    const baseElements = [...base.elements];
    const incomingElements = [...incoming.elements];
    const keyOf = (element: ArrayElementNode): string =>
      equalityKey(valueNodeToValue(element.value));
    const baseKeys = baseElements.map(keyOf);
    const incomingKeys = incomingElements.map(keyOf);
    const usedBase = new Set<number>();
    const usedIncoming = new Set<number>();
    return deepFreeze<ArrayValueNode>({
      ...deepClone(precedence === 'incoming' ? incoming : base),
      elements: value.map((item) => {
        const itemKey = equalityKey(item);
        const findBase = (): number =>
          baseKeys.findIndex((key, index) => !usedBase.has(index) && key === itemKey);
        const findIncoming = (): number =>
          incomingKeys.findIndex((key, index) => !usedIncoming.has(index) && key === itemKey);
        const sourceOrder =
          precedence === 'incoming'
            ? (['incoming', 'base'] as const)
            : (['base', 'incoming'] as const);
        for (const source of sourceOrder) {
          const matchIndex = source === 'base' ? findBase() : findIncoming();
          if (matchIndex < 0) continue;
          if (source === 'base') {
            usedBase.add(matchIndex);
            return deepClone(baseElements[matchIndex]!);
          }
          usedIncoming.add(matchIndex);
          return deepClone(incomingElements[matchIndex]!);
        }
        const node = createValueNode(item, selectedFallback.loc);
        return { type: 'ArrayElementNode', value: node, loc: node.loc };
      }),
    });
  }

  if (
    base?.type === 'ObjectValueNode' &&
    incoming?.type === 'ObjectValueNode' &&
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value)
  ) {
    const record = value as Record<string, Value>;
    const baseFields = new Map(base.fields.map((field) => [field.name, field]));
    const incomingFields = new Map(incoming.fields.map((field) => [field.name, field]));
    const baseNames = new Set(baseFields.keys());
    const incomingNames = new Set(incomingFields.keys());
    const selectedLayers = new Map<string, 'base' | 'incoming'>();
    for (const name of Object.keys(record)) {
      selectedLayers.set(
        name,
        precedence === 'incoming'
          ? incomingNames.has(name)
            ? 'incoming'
            : 'base'
          : baseNames.has(name)
            ? 'base'
            : 'incoming'
      );
    }
    const taggedFields = [
      ...base.fields.map((field) => ({ field, layer: 'base' as const })),
      ...incoming.fields.map((field) => ({ field, layer: 'incoming' as const })),
    ];
    const lastIndexes = new Map<string, number>();
    for (const [index, tagged] of taggedFields.entries()) {
      if (selectedLayers.get(tagged.field.name) === tagged.layer) {
        lastIndexes.set(tagged.field.name, index);
      }
    }
    const fields: ObjectFieldNode[] = [];
    const emitted = new Set<string>();
    for (const [index, tagged] of taggedFields.entries()) {
      const { field, layer } = tagged;
      const fieldValue = record[field.name];
      if (fieldValue === undefined || selectedLayers.get(field.name) !== layer) {
        continue;
      }
      fields.push(
        lastIndexes.get(field.name) === index
          ? {
              ...deepClone(field),
              value: mergeValueNodeLocations(
                baseFields.get(field.name)?.value,
                incomingFields.get(field.name)?.value,
                fieldValue,
                precedence,
                field.value
              ),
            }
          : deepClone(field)
      );
      emitted.add(field.name);
    }
    for (const [name, fieldValue] of Object.entries(record)) {
      if (emitted.has(name)) continue;
      const fieldNode = createValueNode(fieldValue, selectedFallback.loc);
      fields.push({
        type: 'ObjectFieldNode',
        name,
        value: fieldNode,
        loc: fieldNode.loc,
      });
    }
    // Keep canonical fields aligned with the merged legacy property order.
    const fieldsByName = new Map<string, ObjectFieldNode[]>();
    for (const field of fields) {
      const matching = fieldsByName.get(field.name) ?? [];
      matching.push(field);
      fieldsByName.set(field.name, matching);
    }
    const orderedFields: ObjectFieldNode[] = [];
    for (const name of Object.keys(record)) {
      orderedFields.push(...(fieldsByName.get(name) ?? []));
    }
    for (const field of fields) {
      if (!Object.hasOwn(record, field.name)) orderedFields.push(field);
    }
    return deepFreeze<ObjectValueNode>({
      ...deepClone(selectObjectNode(base, incoming, precedence, orderedFields)),
      fields: orderedFields,
    });
  }

  const baseValue = base ? valueNodeToValue(base) : undefined;
  const incomingValue = incoming ? valueNodeToValue(incoming) : undefined;
  const baseMatches = base && JSON.stringify(baseValue) === JSON.stringify(value);
  const incomingMatches = incoming && JSON.stringify(incomingValue) === JSON.stringify(value);
  const selected =
    baseMatches && incomingMatches
      ? precedence === 'incoming'
        ? incoming
        : base
      : incomingMatches
        ? incoming
        : baseMatches
          ? base
          : selectedFallback;
  return reconcileValueNode(selected, value);
}

export function reconcileBlockBody(body: BlockBody, content: BlockContent): BlockBody {
  const rawProperties =
    content.type === 'ObjectContent' || content.type === 'MixedContent' ? content.properties : {};
  const text = contentText(content);
  const hasListEntries = body.entries.some((entry) => entry.type === 'ListEntry');
  const hasExplicitItemsField = body.entries.some(
    (entry) => entry.type === 'FieldEntry' && entry.name === 'items'
  );
  const hasSyntheticItems =
    hasListEntries &&
    !hasExplicitItemsField &&
    (content.type === 'ObjectContent' || content.type === 'MixedContent') &&
    !content.listItems &&
    Array.isArray(rawProperties['items']);
  const properties = { ...rawProperties };
  if (hasSyntheticItems) delete properties['items'];
  const syntheticListItems =
    hasSyntheticItems && Array.isArray(rawProperties['items']) ? rawProperties['items'] : [];
  const retainedListItems =
    hasExplicitItemsField &&
    (content.type === 'ObjectContent' || content.type === 'MixedContent') &&
    !content.listItems
      ? body.entries
          .filter((entry): entry is ListEntry => entry.type === 'ListEntry')
          .map((entry) => valueNodeToValue(entry.value))
      : [];
  const listItems =
    content.type === 'ArrayContent'
      ? content.elements
      : content.type === 'ObjectContent' || content.type === 'MixedContent'
        ? (content.listItems ?? (hasSyntheticItems ? syntheticListItems : retainedListItems))
        : [];
  const inlineUses =
    content.type === 'ObjectContent' || content.type === 'MixedContent'
      ? (content.inlineUses ?? [])
      : [];
  const existingText =
    body.legacyText ??
    textFromEntries(body.entries.filter((entry): entry is TextEntry => entry.type === 'TextEntry'));
  const textChanged = text?.value !== existingText?.value;
  const lastFieldIndexes = new Map<string, number>();
  for (const [index, entry] of body.entries.entries()) {
    if (entry.type === 'FieldEntry') lastFieldIndexes.set(entry.name, index);
  }
  const entries: BlockEntry[] = [];
  const sourceListEntries = body.entries
    .map((entry, bodyIndex) => ({ entry, bodyIndex }))
    .filter(
      (candidate): candidate is { entry: ListEntry; bodyIndex: number } =>
        candidate.entry.type === 'ListEntry'
    );
  const usedListSources = new Set<number>();
  const listAssignments: Array<{ targetIndex: number; sourceIndex?: number }> = listItems.map(
    (value, targetIndex) => {
      const valueKey = JSON.stringify(value);
      const sourceIndex = sourceListEntries.findIndex(
        (candidate, candidateIndex) =>
          !usedListSources.has(candidateIndex) &&
          JSON.stringify(valueNodeToValue(candidate.entry.value)) === valueKey
      );
      if (sourceIndex >= 0) {
        usedListSources.add(sourceIndex);
        return { targetIndex, sourceIndex };
      }
      return { targetIndex };
    }
  );
  for (const assignment of listAssignments) {
    if (assignment.sourceIndex !== undefined) continue;
    const preferredSource = assignment.targetIndex;
    const sourceIndex =
      preferredSource < sourceListEntries.length && !usedListSources.has(preferredSource)
        ? preferredSource
        : sourceListEntries.findIndex((_, index) => !usedListSources.has(index));
    if (sourceIndex >= 0) {
      usedListSources.add(sourceIndex);
      assignment.sourceIndex = sourceIndex;
    }
  }
  let previousSourceIndex = -1;
  const hasMonotonicListSources = listAssignments.every((assignment) => {
    if (assignment.sourceIndex === undefined) return true;
    if (assignment.sourceIndex <= previousSourceIndex) return false;
    previousSourceIndex = assignment.sourceIndex;
    return true;
  });
  const listAssignmentByBodyIndex = new Map<number, (typeof listAssignments)[number]>();
  if (hasMonotonicListSources) {
    for (const assignment of listAssignments) {
      if (assignment.sourceIndex !== undefined) {
        listAssignmentByBodyIndex.set(
          sourceListEntries[assignment.sourceIndex]!.bodyIndex,
          assignment
        );
      }
    }
  } else {
    for (const [index, assignment] of listAssignments.entries()) {
      const outputSlot = sourceListEntries[index];
      if (outputSlot) listAssignmentByBodyIndex.set(outputSlot.bodyIndex, assignment);
    }
  }
  const usedLists = new Set<number>();
  const usedUses = new Set<number>();
  let emittedText = false;

  for (const [index, entry] of body.entries.entries()) {
    if (entry.type === 'PresentationEntry') {
      entries.push(deepClone(entry));
      continue;
    }
    if (entry.type === 'FieldEntry') {
      if (!Object.hasOwn(properties, entry.name)) continue;
      entries.push(
        lastFieldIndexes.get(entry.name) === index
          ? {
              ...deepClone(entry),
              value: reconcileValueNode(entry.value, properties[entry.name]!),
            }
          : deepClone(entry)
      );
      continue;
    }
    if (entry.type === 'TextEntry') {
      if (text && (!textChanged || !emittedText)) {
        entries.push(
          textChanged
            ? {
                type: 'TextEntry',
                text: text.value,
                loc: deepClone(entry.loc),
              }
            : deepClone(entry)
        );
        emittedText = true;
      }
      continue;
    }
    if (entry.type === 'ListEntry') {
      const assignment = listAssignmentByBodyIndex.get(index);
      if (assignment) {
        const value = listItems[assignment.targetIndex]!;
        const sourceEntry =
          assignment.sourceIndex !== undefined
            ? sourceListEntries[assignment.sourceIndex]!.entry
            : entry;
        usedLists.add(assignment.targetIndex);
        entries.push({
          ...deepClone(sourceEntry),
          value: reconcileValueNode(sourceEntry.value, value),
        });
      }
      continue;
    }
    const useKey = JSON.stringify(entry.declaration);
    const matchIndex = inlineUses.findIndex(
      (declaration, useIndex) => !usedUses.has(useIndex) && JSON.stringify(declaration) === useKey
    );
    if (matchIndex >= 0) {
      usedUses.add(matchIndex);
      entries.push(deepClone(entry));
    }
  }

  for (const [name, value] of Object.entries(properties)) {
    if (!lastFieldIndexes.has(name)) {
      const valueNode = createValueNode(value, content.loc);
      entries.push({
        type: 'FieldEntry',
        name,
        value: valueNode,
        loc: valueNode.loc,
      });
    }
  }
  for (const [index, value] of listItems.entries()) {
    if (!usedLists.has(index)) {
      const valueNode = createValueNode(value, content.loc);
      entries.push({
        type: 'ListEntry',
        value: valueNode,
        loc: valueNode.loc,
      });
    }
  }
  for (const [index, declaration] of inlineUses.entries()) {
    if (!usedUses.has(index)) {
      entries.push({
        type: 'InlineUseEntry',
        declaration: deepClone(declaration),
        loc: deepClone(declaration.loc),
      });
    }
  }
  if (text && !emittedText) {
    entries.push({
      type: 'TextEntry',
      text: text.value,
      loc: deepClone(text.loc),
    });
  }

  return createBlockBody(entries, body.loc, {
    projection: content.type,
    ...(text ? { text } : {}),
  });
}

/** @internal Used by the resolver for block composition. */
export function prepareBlockContentForMerge(
  body: BlockBody | undefined,
  content: BlockContent
): BlockContent {
  if (!body || (content.type !== 'ObjectContent' && content.type !== 'MixedContent')) {
    return deepClone(content) as BlockContent;
  }
  const reconciled = reconcileBlockBody(body, content);
  const hasExplicitItemsField = reconciled.entries.some(
    (entry) => entry.type === 'FieldEntry' && entry.name === 'items'
  );
  const listItems = reconciled.entries
    .filter((entry): entry is ListEntry => entry.type === 'ListEntry')
    .map((entry) => valueNodeToValue(entry.value));
  if (
    hasExplicitItemsField ||
    content.listItems ||
    listItems.length === 0 ||
    !Array.isArray(content.properties['items'])
  ) {
    return deepClone(content) as BlockContent;
  }
  const prepared = deepClone(content) as ObjectContent | MixedContent;
  delete prepared.properties['items'];
  prepared.listItems = listItems;
  return prepared;
}

interface EntryNode {
  readonly value: ValueNode;
}

/** A list entry with an equal value in the local file takes the place of that entry. */
function withLocalElements<T extends EntryNode>(
  entries: readonly T[],
  others: readonly T[],
  file: string
): T[] {
  // The last entry of a key stays in a map, so the first one in the file comes last.
  const local = new Map(
    others
      .filter((entry) => entry.value.loc.file === file)
      .reverse()
      .map((entry) => [equalityKey(valueNodeToValue(entry.value)), entry])
  );
  if (local.size === 0) return [...entries];
  return entries.map((entry) => {
    if (entry.value.loc.file === file) return entry;
    return local.get(equalityKey(valueNodeToValue(entry.value))) ?? entry;
  });
}

function withLocalListEntries(
  entries: readonly BlockEntry[],
  others: readonly BlockEntry[],
  file: string
): BlockEntry[] {
  const isListEntry = (entry: BlockEntry): entry is ListEntry => entry.type === 'ListEntry';
  const placed = withLocalElements(entries.filter(isListEntry), others.filter(isListEntry), file);
  let next = 0;
  return entries.map((entry) => (isListEntry(entry) ? placed[next++]! : entry));
}

/** The fields, where a value which the local file has too is in the place it has there. */
function withLocalFields<T extends FieldEntry | ObjectFieldNode>(
  fields: readonly T[],
  others: readonly T[],
  file: string
): T[] {
  const byName = new Map(others.map((field) => [field.name, field]));
  return fields.map((field) => {
    const other = byName.get(field.name);
    if (!other) return field;
    const value = withLocalNode(field.value, other.value, file);
    return { ...field, value, loc: value.loc === other.value.loc ? other.loc : field.loc };
  });
}

/** Whether the local file has the second value and not the first one. */
function isPlacedBy(node: ValueNode, other: ValueNode, file: string): boolean {
  return node.loc.file !== file && other.loc.file === file;
}

/** A list or map is in the local place when all it holds is in the local file. */
function containerPlace(
  node: ValueNode,
  other: ValueNode,
  held: readonly EntryNode[],
  file: string
): SourceLocation {
  const isLocal = held.every(({ value }) => value.loc.file === file);
  return isLocal && isPlacedBy(node, other, file) ? other.loc : node.loc;
}

/** Only places change here. The value and the order of its fields and entries stay. */
function withLocalNode(node: ValueNode, other: ValueNode, file: string): ValueNode {
  if (node.type === 'ArrayValueNode' && other.type === 'ArrayValueNode') {
    const elements = withLocalElements(node.elements, other.elements, file);
    return { ...node, elements, loc: containerPlace(node, other, elements, file) };
  }
  if (node.type === 'ObjectValueNode' && other.type === 'ObjectValueNode') {
    const fields = withLocalFields(node.fields, other.fields, file);
    return { ...node, fields, loc: containerPlace(node, other, fields, file) };
  }
  const isEqual =
    (node.type === 'ScalarValueNode' || node.type === 'TextValueNode') &&
    node.type === other.type &&
    node.value === other.value;
  return isEqual && isPlacedBy(node, other, file) ? other : node;
}

/**
 * A value which the local file and an import both have is one value after the merge, and keeps the
 * line of the local file. This gives the values of a body the places of the equal values of the
 * other body, when those are in the local file.
 *
 * @internal Used by the block merge.
 */
export function withLocalPlaces(body: BlockBody, other: BlockBody, file: string): BlockBody {
  const isField = (entry: BlockEntry): entry is FieldEntry => entry.type === 'FieldEntry';
  const fields = withLocalFields(body.entries.filter(isField), other.entries.filter(isField), file);
  const localText = other.entries.find(
    (entry): entry is TextEntry => entry.type === 'TextEntry' && entry.loc.file === file
  );
  let next = 0;
  const entries = body.entries.map((entry) => {
    if (isField(entry)) return fields[next++]!;
    const isLocalText = entry.type === 'TextEntry' && entry.text === localText?.text;
    return isLocalText && entry.loc.file !== file ? { ...entry, loc: localText.loc } : entry;
  });
  return { ...body, entries: withLocalListEntries(entries, other.entries, file) };
}

/** @internal Used by the resolver for block composition. */
export function composeBlockBodies(
  baseBody: BlockBody | undefined,
  incomingBody: BlockBody | undefined,
  baseContent: BlockContent,
  incomingContent: BlockContent,
  mergedContent: BlockContent,
  blockName?: string
): BlockBody {
  const incoming = incomingBody ?? blockContentToBody(incomingContent);
  const writtenBase = baseBody ?? blockContentToBody(baseContent);
  const base = {
    ...writtenBase,
    entries: withLocalListEntries(writtenBase.entries, incoming.entries, incoming.loc.file),
  };
  const text = contentText(mergedContent);
  const incomingFieldNames = new Set(
    incoming.entries
      .filter((entry): entry is FieldEntry => entry.type === 'FieldEntry')
      .map((entry) => entry.name)
  );
  const baseFields = new Map(
    base.entries
      .filter((entry): entry is FieldEntry => entry.type === 'FieldEntry')
      .map((entry) => [entry.name, entry])
  );
  const mergedProperties =
    mergedContent.type === 'ObjectContent' || mergedContent.type === 'MixedContent'
      ? mergedContent.properties
      : {};
  const presentation = selectPresentationEntries(
    base.entries,
    incoming.entries,
    'incoming',
    blockName
  );
  const selectedBasePresentation = new Set(presentation.base);
  const selectedIncomingPresentation = new Set(presentation.incoming);
  const lastIncomingIndexes = new Map<string, number>();
  for (const [index, entry] of incoming.entries.entries()) {
    if (entry.type === 'FieldEntry') lastIncomingIndexes.set(entry.name, index);
  }
  const incomingEntries = incoming.entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      ({ entry }) => entry.type !== 'PresentationEntry' || selectedIncomingPresentation.has(entry)
    )
    .map(({ entry, index }) => ({
      name: entry.type === 'FieldEntry' ? entry.name : undefined,
      entry:
        entry.type === 'FieldEntry' &&
        lastIncomingIndexes.get(entry.name) === index &&
        baseFields.has(entry.name) &&
        mergedProperties[entry.name] !== undefined
          ? ({
              ...deepClone(entry),
              value: mergeValueNodeLocations(
                baseFields.get(entry.name)!.value,
                entry.value,
                mergedProperties[entry.name]!,
                'incoming',
                entry.value
              ),
            } satisfies FieldEntry)
          : deepClone(entry),
    }));

  // A field the base already declares keeps the base position, so composition
  // never reorders the block: only genuinely new entries append.
  const consumedIncoming = new Set<number>();
  const composed: BlockEntry[] = [];
  const replacedNames = new Set<string>();
  for (const entry of base.entries) {
    if (entry.type === 'PresentationEntry' && !selectedBasePresentation.has(entry)) continue;
    if (entry.type === 'FieldEntry' && incomingFieldNames.has(entry.name)) {
      if (replacedNames.has(entry.name)) continue;
      replacedNames.add(entry.name);
      for (const [index, candidate] of incomingEntries.entries()) {
        if (candidate.name !== entry.name) continue;
        consumedIncoming.add(index);
        composed.push(candidate.entry);
      }
      continue;
    }
    composed.push(deepClone(entry));
  }
  for (const [index, candidate] of incomingEntries.entries()) {
    if (consumedIncoming.has(index)) continue;
    composed.push(candidate.entry);
  }

  return reconcileBlockBody(
    createBlockBody(composed, mergedContent.loc, {
      projection: mergedContent.type,
      ...(text ? { text } : {}),
    }),
    mergedContent
  );
}

function blockContentToValue(content: BlockContent): Value {
  if (content.type === 'TextContent') return content.value;
  if (content.type === 'ArrayContent') return deepClone(content.elements);
  if (content.type === 'MixedContent') {
    return content.text || content.listItems || content.inlineUses
      ? (deepClone(content) as unknown as Value)
      : deepClone(content.properties);
  }
  return deepClone(content.properties);
}

/** The same field, moved from a block body into an object value. */
function fieldEntryToObjectField(entry: FieldEntry): ObjectFieldNode {
  return { ...deepClone(entry), type: 'ObjectFieldNode' };
}

/** The list of the dash entries of a body as a field, each entry with its own place. */
function placeEntries(field: ObjectFieldNode, body: BlockBody): ObjectFieldNode {
  const elements = deepClone(entryElements(body));
  const count = field.value.type === 'ArrayValueNode' ? field.value.elements.length : 0;
  // A list which the statement did not write as entries has no places of its own
  if (count === 0 || count !== elements.length) return field;
  const { loc } = elements[0]!;
  return { ...field, value: { type: 'ArrayValueNode', elements, loc }, loc };
}

/** A field of the content with its place. Without a field `items` it holds the dash entries. */
function placeField(
  field: ObjectFieldNode,
  bodyFields: ReadonlyMap<string, FieldEntry>,
  body: BlockBody
): ObjectFieldNode {
  const bodyField = bodyFields.get(field.name);
  if (bodyField) return fieldEntryToObjectField(bodyField);
  return field.name === 'items' ? placeEntries(field, body) : field;
}

function blockBodyToValueNode(body: BlockBody, content: BlockContent): ValueNode {
  const value = blockContentToValue(content);
  const fallback = createValueNode(value, body.loc);
  if (fallback.type === 'ArrayValueNode') {
    const listEntries = body.entries.filter(
      (entry): entry is ListEntry => entry.type === 'ListEntry'
    );
    if (listEntries.length === fallback.elements.length) {
      return {
        ...fallback,
        elements: listEntries.map((entry) => ({
          type: 'ArrayElementNode',
          value: deepClone(entry.value),
          loc: deepClone(entry.loc),
        })),
      };
    }
  }
  if (fallback.type === 'ObjectValueNode') {
    const bodyFields = new Map(
      body.entries
        .filter((entry): entry is FieldEntry => entry.type === 'FieldEntry')
        .map((entry) => [entry.name, entry])
    );
    if (content.type === 'MixedContent') {
      const textEntry = body.entries.find(
        (entry): entry is TextEntry => entry.type === 'TextEntry'
      );
      const useEntries = body.entries.filter((entry) => entry.type === 'InlineUseEntry');
      return deepFreeze<ObjectValueNode>({
        ...fallback,
        fields: fallback.fields.map((field) => {
          if (field.name === 'properties' && field.value.type === 'ObjectValueNode') {
            return {
              ...field,
              value: {
                ...field.value,
                fields: field.value.fields.map((property) =>
                  placeField(property, bodyFields, body)
                ),
              },
            };
          }
          if (field.name === 'text' && content.text && textEntry) {
            return {
              ...field,
              value: createValueNode(content.text, textEntry.loc),
              loc: deepClone(textEntry.loc),
            };
          }
          if (field.name === 'listItems') return placeEntries(field, body);
          if (field.name === 'inlineUses' && useEntries.length > 0) {
            return { ...field, loc: deepClone(useEntries[0]!.loc) };
          }
          return field;
        }),
      });
    }
    return {
      ...fallback,
      fields: fallback.fields.map((field) => placeField(field, bodyFields, body)),
    };
  }
  const textEntry = body.entries.find((entry): entry is TextEntry => entry.type === 'TextEntry');
  return textEntry ? createValueNode(value, textEntry.loc) : fallback;
}

/**
 * The node of the object of an `@extend` with dash entries next to a field `items`. Both are
 * one list in the merged value, so their nodes are one list here, each with its own place.
 */
function joinListEntries(node: ValueNode, body: BlockBody, content: BlockContent): ValueNode {
  if (content.type !== 'ObjectContent' || !content.listItems || node.type !== 'ObjectValueNode') {
    return node;
  }
  return joinEntriesToItems(node, body);
}

/** The nodes of the dash entries, each with the place of its statement. */
function entryElements(body: BlockBody): ArrayElementNode[] {
  return body.entries
    .filter((entry): entry is ListEntry => entry.type === 'ListEntry')
    .map(({ value, loc }) => ({ type: 'ArrayElementNode', value, loc }));
}

/**
 * A text with fields keeps the dash entries of an `@extend` apart from its fields, in
 * `listItems`. This is the field with their places, when the statement has an object.
 */
function separateEntries(body: BlockBody, content: BlockContent): ObjectFieldNode | undefined {
  if (content.type !== 'ObjectContent' || !content.listItems) return undefined;
  return entriesField(body);
}

/** The dash entries of a statement as a field, each with its place. */
function entriesField(body: BlockBody): ObjectFieldNode {
  const elements = entryElements(body);
  const loc = elements[0]?.loc ?? body.loc;
  return {
    type: 'ObjectFieldNode',
    name: 'listItems',
    value: { type: 'ArrayValueNode', elements, loc },
    loc,
  };
}

/** Put the nodes of the dash entries in front of the `items` field of this node. */
function joinEntriesToItems(node: ObjectValueNode, body: BlockBody): ObjectValueNode {
  const entries = entryElements(body);
  return replaceFields(node, 'items', ({ value, loc }) => {
    const rest =
      value.type === 'ArrayValueNode'
        ? value.elements
        : [{ type: 'ArrayElementNode' as const, value, loc }];
    return { type: 'ArrayValueNode', elements: [...entries, ...rest], loc };
  });
}

/** The node with a new value in each field of this name. */
function replaceFields(
  node: ObjectValueNode,
  name: string,
  value: (field: ObjectFieldNode) => ValueNode
): ObjectValueNode {
  const fields = node.fields.map((field) =>
    field.name === name ? { ...field, value: value(field) } : field
  );
  return { ...node, fields };
}

/** An extension of a value with a text and fields, in the form of such a value. */
function mixedContentNode(incoming: ValueNode, text: TextContent | undefined): ValueNode {
  const isObject = incoming.type === 'ObjectValueNode';
  // A text can be written only as the text of a value which has one
  if (isObject ? isMixedContentNode(incoming) : !text) return incoming;
  const field: ObjectFieldNode = {
    type: 'ObjectFieldNode',
    name: isObject ? 'properties' : 'text',
    value: isObject ? incoming : createValueNode(text as unknown as Value, incoming.loc),
    loc: deepClone(incoming.loc),
  };
  return { type: 'ObjectValueNode', fields: [field], loc: deepClone(incoming.loc) };
}

/** The steps to a field in the tree. The fields of a value with a text are below `properties`. */
function treeSteps(path: readonly string[], value: Value): readonly string[] {
  const isMixedField =
    path[0] && isNodeOfType(value, 'MixedContent') && Object.hasOwn(value.properties, path[0]);
  return isMixedField ? ['properties', ...path] : path;
}

/** Merges the node of a statement into the node which it names. */
function mergeNamedNode(
  base: ValueNode,
  incoming: ValueNode,
  value: Value,
  listItems?: ObjectFieldNode
): ValueNode {
  if (base.type !== 'ObjectValueNode' || !isNodeOfType(value, 'MixedContent')) {
    return mergeValueNodeLocations(base, incoming, value, 'incoming', incoming);
  }
  // A statement which names the value by path writes all its fields into `properties`
  const mixed = mixedContentNode(incoming, value.text);
  const node =
    listItems && mixed.type === 'ObjectValueNode'
      ? { ...mixed, fields: [...mixed.fields, listItems] }
      : mixed;
  // Its node has that form already, so nothing in it is moved
  return mergeValueNodeLocations(base, node, value, 'incoming', node, (_, aligned) => aligned);
}

/** The value of the last field with this name. */
function fieldValue(node: ValueNode | undefined, name: string): ValueNode | undefined {
  if (node?.type !== 'ObjectValueNode') return undefined;
  return [...node.fields].reverse().find((field) => field.name === name)?.value;
}

/** An element for a value which no source has. */
function elementNode(item: Value, loc: SourceLocation): ArrayElementNode {
  return { type: 'ArrayElementNode', value: createValueNode(item, loc), loc };
}

/**
 * The nodes of a joined list after a write: the entries, then what the maps or texts of the
 * base and of the statement give, each value with its place.
 */
function joinedListNode(
  base: ArrayValueNode,
  written: ValueNode,
  value: readonly Value[],
  precedence: 'base' | 'incoming'
): ValueNode {
  const partIndex = itemsPartIndex(value);
  const merged = value[partIndex]!;
  const isPart = (element: ArrayElementNode): boolean => canHold(merged, element.value);
  const basePart = [...base.elements].reverse().find(isPart);
  if (!basePart) return written;
  const writtenElements =
    written.type === 'ArrayValueNode'
      ? [...written.elements]
      : [{ type: 'ArrayElementNode' as const, value: written, loc: written.loc }];
  const index = writtenElements.map(isPart).lastIndexOf(true);
  const last = index < 0 ? basePart : writtenElements[index]!;
  const all =
    precedence === 'incoming'
      ? [...writtenElements, ...base.elements]
      : [...base.elements, ...writtenElements];
  const sourceOf = (item: Value): ArrayElementNode | undefined =>
    all.find((element) => isSameValue(element.value, item));
  // An equal text stays once, so another text can be the last one. Then nothing was written into it.
  // A map which changes nothing still is a write, its fields have their places
  if (isTextContent(merged) && !isSameValue(last.value, merged) && sourceOf(merged)) {
    const elements = value.map((item) => sourceOf(item) ?? elementNode(item, base.loc));
    return { type: 'ArrayValueNode', elements, loc: written.loc };
  }
  const part = index < 0 ? basePart : writtenElements.splice(index, 1)[0]!;
  const joined =
    index < 0 ? basePart.value : mergePartNode(basePart.value, part.value, merged, precedence);
  const kept = base.elements.filter((element) => element !== basePart);
  // A reconciled base has lost places, so the statement goes first when it wins
  const sources =
    precedence === 'incoming' ? [...writtenElements, ...kept] : [...kept, ...writtenElements];
  const partLoc = isEmptyMapNode(part.value) ? basePart.loc : part.loc;
  const elements = value.map((item, position): ArrayElementNode => {
    if (position === partIndex) return { ...part, value: joined, loc: partLoc };
    const source = [...sources, basePart].find((element) => isSameValue(element.value, item));
    return source ?? elementNode(item, base.loc);
  });
  return { type: 'ArrayValueNode', elements, loc: written.loc };
}

/**
 * Whether the node can be a part of the merged one. A list can hold a map and a text, so a
 * text is a part of a text, and a map is a part of a map which has all its fields.
 */
function canHold(merged: Value, node: ValueNode): boolean {
  if (node.type === 'TextValueNode') {
    return isTextContent(merged) || isNodeOfType(merged, 'MixedContent');
  }
  if (node.type !== 'ObjectValueNode' || isTextContent(merged)) return false;
  if (isMixedContentNode(node)) return isNodeOfType(merged, 'MixedContent');
  const fields = isNodeOfType(merged, 'MixedContent') ? merged.properties : (merged as object);
  return node.fields.every((field) => Object.hasOwn(fields, field.name));
}

/** The part of a joined list after a write, each value with its place. */
function mergePartNode(
  base: ValueNode,
  written: ValueNode,
  merged: Value,
  precedence: 'base' | 'incoming'
): ValueNode {
  // A text which gets fields, or a map which gets a text: each keeps its place
  const isText = base.type === 'TextValueNode';
  const isMap = base.type === 'ObjectValueNode' && !isMixedContentNode(base);
  if ((isText || isMap) && isNodeOfType(merged, 'MixedContent')) {
    const content = merged.text as unknown as Value;
    const text = isText ? reconcileValueNode(base, content) : createValueNode(content, written.loc);
    // Only a text with fields has them apart, a map can have a field with the name `properties`
    const isApart = written.type === 'ObjectValueNode' && isMixedContentNode(written);
    const apart = isApart ? fieldValue(written, 'properties') : undefined;
    const fields = apart ?? written;
    const properties = isText
      ? reconcileValueNode(fields, merged.properties)
      : mergeValueNodeLocations(base, fields, merged.properties, precedence, fields);
    const shell = createValueNode(merged, written.loc) as ObjectValueNode;
    const withText = replaceFields(shell, 'text', () => text);
    return replaceFields(withText, 'properties', () => properties);
  }
  return mergeValueNodeLocations(base, written, merged, precedence, written);
}

function isSameValue(node: ValueNode, value: Value): boolean {
  return equalityKey(valueNodeToValue(node)) === equalityKey(value);
}

/** The node which holds the fields of an author: `properties` for a text with fields. */
function authoredFieldsNode<T extends ValueNode | undefined>(node: T): ValueNode | T {
  const isMixed = node?.type === 'ObjectValueNode' && isMixedContentNode(node);
  return (isMixed && fieldValue(node, 'properties')) || node;
}

/** The dash entries of a statement, of which the last one takes the map or text of the base. */
function withMapInLastElement(
  list: ValueNode,
  map: ValueNode,
  merged: readonly Value[]
): ValueNode {
  const last = list.type === 'ArrayValueNode' ? list.elements.at(-1) : undefined;
  // A statement can replace the value with an empty list
  if (list.type !== 'ArrayValueNode' || !last || merged.length === 0) return list;
  const value = mergePartNode(map, last.value, merged.at(-1) as Value, 'incoming');
  const loc = isEmptyMapNode(last.value) ? map.loc : last.loc;
  return { ...list, elements: [...list.elements.slice(0, -1), { ...last, value, loc }] };
}

/**
 * The reconciled base has lost places where the merge changed the shape of `items`, so they
 * come from the base as it was: a map or a text which the dash entries join, and a joined
 * list which gets a new map or entry.
 */
function withBaseMap(
  incoming: ValueNode,
  original: ValueNode | undefined,
  value: Value,
  listItems?: ObjectFieldNode
): ValueNode {
  // A path which ends at the list writes it with no field around it
  if (original?.type === 'ArrayValueNode' && itemsPartIndex(value) >= 0) {
    const written =
      listItems?.value.type === 'ArrayValueNode'
        ? {
            type: 'ArrayValueNode' as const,
            elements: [
              ...listItems.value.elements,
              { type: 'ArrayElementNode' as const, value: incoming, loc: incoming.loc },
            ],
            loc: incoming.loc,
          }
        : incoming;
    return joinedListNode(original, written, value as Value[], 'incoming');
  }
  // A text next to the entries puts the fields of the value under `properties`
  if (isNodeOfType(value, 'MixedContent') && incoming.type === 'ObjectValueNode') {
    const fields = authoredFieldsNode(incoming);
    const properties = value.properties as unknown as Value;
    const placed = withBaseMap(fields, authoredFieldsNode(original), properties);
    return fields === incoming ? placed : replaceFields(incoming, 'properties', () => placed);
  }
  const nested = withBaseMapsBelow(incoming, original, value);
  const map = fieldValue(original, 'items');
  const list = fieldValue(nested, 'items');
  const merged = isRecord(value) ? value['items'] : undefined;
  if (nested.type !== 'ObjectValueNode' || !map || !list || !Array.isArray(merged)) {
    return nested;
  }
  if (map.type === 'ArrayValueNode') {
    if (itemsPartIndex(merged) < 0) return nested;
    const joined = joinedListNode(map, list, merged, 'incoming');
    return replaceFields(nested, 'items', () => joined);
  }
  const joined = withMapInLastElement(list, map, merged);
  return replaceFields(nested, 'items', () => joined);
}

/** The same for the fields of a map, such as `metadata: { items: [...] }` in a skill. */
function withBaseMapsBelow(
  incoming: ValueNode,
  original: ValueNode | undefined,
  value: Value
): ValueNode {
  if (incoming.type !== 'ObjectValueNode' || !isRecord(value)) return incoming;
  const fields = incoming.fields.map((field) => {
    const before = fieldValue(original, field.name);
    const merged = value[field.name] as Value;
    if (before?.type !== 'ObjectValueNode' || !isRecord(merged)) return field;
    return { ...field, value: withBaseMap(field.value, before, merged) };
  });
  return { ...incoming, fields };
}

/** Whether the path goes on below a list, which the value still is. */
function isBelowList(original: ValueNode | undefined, value: Value): original is ArrayValueNode {
  return original?.type === 'ArrayValueNode' && Array.isArray(value);
}

/** A path below a list `items` writes into one element, the others stay as they were. */
function mergeBelowList(
  base: ArrayValueNode,
  incoming: ValueNode,
  path: readonly string[],
  value: Value[],
  original: ArrayValueNode,
  listItems?: ObjectFieldNode
): ValueNode {
  const index = itemsPartIndex(value);
  // The reconciled element has the shape of the merged one, such as a text with fields
  const shaped = base.elements[index]!.value;
  const before = original.elements[index]!.value;
  const next = mergeValueNodeAtPath(shaped, incoming, path, value[index]!, before, listItems);
  const elements = original.elements.map((element, at) =>
    at === index ? { ...element, value: next } : element
  );
  return { ...original, elements };
}

function mergeValueNodeAtPath(
  base: ValueNode,
  incoming: ValueNode,
  path: readonly string[],
  value: Value,
  original?: ValueNode,
  listItems?: ObjectFieldNode
): ValueNode {
  const steps = treeSteps(path, value);
  const current = steps[0];
  if (!current) {
    return mergeNamedNode(
      base,
      withBaseMap(incoming, original, value, listItems),
      value,
      listItems
    );
  }
  if (isBelowList(original, value)) {
    const list = base as ArrayValueNode;
    return mergeBelowList(list, incoming, path, value as Value[], original, listItems);
  }
  if (base.type !== 'ObjectValueNode' || !isRecord(value)) {
    return mergeValueNodeLocations(base, incoming, value, 'incoming', incoming);
  }

  const record = value as Record<string, Value>;
  const targetValue = record[current];
  if (targetValue === undefined) return base;
  const lastIndexes = new Map<string, number>();
  for (const [index, field] of base.fields.entries()) {
    lastIndexes.set(field.name, index);
  }
  const targetIndex = lastIndexes.get(current);
  const targetField = targetIndex === undefined ? undefined : base.fields[targetIndex];
  const originalFields =
    original?.type === 'ObjectValueNode'
      ? new Map(original.fields.map((field) => [field.name, field]))
      : new Map<string, ObjectFieldNode>();
  const originalTarget = originalFields.get(current);
  const targetNode = targetField?.value ?? createValueNode(targetValue, incoming.loc);
  const nextValue = mergeValueNodeAtPath(
    targetNode,
    incoming,
    steps.slice(1),
    targetValue,
    originalTarget?.value,
    listItems
  );
  const fields: ObjectFieldNode[] = [];
  const emitted = new Set<string>();
  for (const [index, field] of base.fields.entries()) {
    if (!Object.hasOwn(record, field.name)) continue;
    fields.push(
      field.name === current && targetIndex === index
        ? {
            ...deepClone(field),
            value: nextValue,
            loc: deepClone(originalTarget ? field.loc : incoming.loc),
          }
        : deepClone(field)
    );
    emitted.add(field.name);
  }
  for (const [name, fieldValue] of Object.entries(record)) {
    if (emitted.has(name)) continue;
    const fieldNode = name === current ? nextValue : createValueNode(fieldValue, base.loc);
    fields.push({
      type: 'ObjectFieldNode',
      name,
      value: fieldNode,
      loc: deepClone(name === current ? incoming.loc : fieldNode.loc),
    });
  }
  return {
    ...deepClone(base),
    fields,
  };
}

/**
 * The value at the path, through the fields of an author only.
 *
 * @param joinsItems - A path below a list `items` goes into one element, as in `stepIntoItems`
 */
function authoredValueAtPath(
  base: BlockContent,
  path: readonly string[],
  joinsItems = true
): unknown {
  let target: unknown =
    base.type === 'ObjectContent' || base.type === 'MixedContent' ? base.properties : undefined;
  for (const [index, key] of path.entries()) {
    const isBelowItems = joinsItems && path[index - 1] === 'items' && Array.isArray(target);
    const holder = isBelowItems ? (target as unknown[])[itemsPartIndex(target)] : target;
    const fields = authoredFields(holder);
    target = fields && Object.hasOwn(fields, key) ? fields[key] : undefined;
  }
  return target;
}

/**
 * The list which an `@extend` with a path writes. The parser gives such a body
 * as an object with `items`, which it stays when the target is an object. An
 * empty body is an empty list when the target is a list.
 *
 * @param isListProperty - The path names a list, whatever the target holds now
 * @param joinsItems - False below the `items` of a skill itself
 * @internal Shared by the resolvers.
 */
export function listContentAtPath(
  body: BlockBody | undefined,
  base: BlockContent,
  path: readonly string[],
  loc: SourceLocation,
  isListProperty = false,
  joinsItems = true
): ArrayContent | undefined {
  if (!body) return undefined;
  const entries = body.entries.filter((entry) => entry.type !== 'PresentationEntry');
  const items = entries.filter((entry): entry is ListEntry => entry.type === 'ListEntry');
  if (items.length !== entries.length) return undefined;

  const target = authoredValueAtPath(base, path, joinsItems);
  const isObject = isRecord(target) && !isTextContent(target as Value);
  const isList = items.length === 0 ? Array.isArray(target) : isListProperty || !isObject;
  if (!isList) return undefined;
  return { type: 'ArrayContent', elements: items.map((item) => valueNodeToValue(item.value)), loc };
}

/**
 * The content of an `@extend` with a path to a list `items` which ends with a map or a text. The
 * parser reads dash entries next to fields as the field `items`, so they are set apart here: they
 * are entries of the list, and the fields are for its element. Entries over an object whose
 * `items` is a map are set apart too, so that they do not replace the map.
 *
 * @param joinsItems - False below the `items` of a skill itself
 * @internal Shared by the resolvers.
 */
export function contentBesideEntries(
  body: BlockBody | undefined,
  content: BlockContent,
  base: BlockContent,
  path: readonly string[],
  joinsItems = true
): BlockContent {
  if (!joinsItems) return content;
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const entries = body?.entries ?? [];
  const isFolded =
    !content.listItems &&
    entries.some((entry) => entry.type === 'ListEntry') &&
    !entries.some((entry) => entry.type === 'FieldEntry' && entry.name === 'items');
  if (!isFolded) return content;
  const target = authoredValueAtPath(base, path);
  const takesEntries =
    path.at(-1) === 'items' && Array.isArray(target)
      ? itemsPartIndex(target) >= 0
      : isFilledMap(authoredValueAtPath(base, [...path, 'items']));
  if (!takesEntries) return content;
  const { items, ...properties } = content.properties;
  return { ...content, properties, listItems: items as Value[] };
}

/**
 * An `@extend` with each of its dash entries next to an `items` field once. An equal entry
 * goes from the content and from the canonical body, so the places of the others stay theirs.
 *
 * @internal Shared by the resolvers.
 */
export function withUniqueEntries(ext: ExtendBlock): ExtendBlock {
  const { content, canonicalBody } = ext;
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return ext;
  const written = content.listItems ?? [];
  const listItems = deduplicateArray(written);
  if (listItems.length === written.length) return ext;

  let kept = 0;
  const isKept = written.map((item) => item === listItems[kept] && ++kept > 0);
  let next = 0;
  const entries = canonicalBody?.entries.filter(
    (entry) => entry.type !== 'ListEntry' || isKept[next++] !== false
  );
  return {
    ...ext,
    content: { ...content, listItems },
    ...(canonicalBody && entries ? { canonicalBody: { ...canonicalBody, entries } } : {}),
  };
}

/**
 * The list which an `@extend` with a path adds to a list outside of `@skills`. Over an object or
 * a text block, the entries go to its field `items`. A plain value is replaced.
 *
 * @internal Shared by the resolvers.
 */
export function listContentOverList(
  body: BlockBody | undefined,
  base: BlockContent,
  path: readonly string[],
  loc: SourceLocation
): ArrayContent | undefined {
  const isOverList = Array.isArray(authoredValueAtPath(base, path));
  return isOverList ? listContentAtPath(body, base, path, loc) : undefined;
}

/**
 * Without an `items` field, the dash entries of a block are read as `items`.
 * This adds the entries which a path writes to them, each with its own place.
 * An entry which is there already gets the new place.
 */
function withRootEntries(
  base: BlockBody,
  incoming: BlockBody,
  incomingContent: BlockContent,
  path: readonly string[]
): BlockBody {
  if (path.length !== 1 || path[0] !== 'items' || incomingContent.type !== 'ArrayContent') {
    return base;
  }
  const hasOwnField = base.entries.some(
    (entry) => entry.type === 'FieldEntry' && entry.name === 'items'
  );
  if (hasOwnField || !base.entries.some((entry) => entry.type === 'ListEntry')) return base;

  const keyOf = (entry: ListEntry): string => equalityKey(valueNodeToValue(entry.value));
  const added = new Map(
    incoming.entries
      .filter((entry): entry is ListEntry => entry.type === 'ListEntry')
      .map((entry) => [keyOf(entry), entry])
  );
  const kept = base.entries.map((entry) => {
    if (entry.type !== 'ListEntry') return entry;
    const key = keyOf(entry);
    const written = added.get(key);
    added.delete(key);
    return written ?? entry;
  });
  return createBlockBody([...kept, ...added.values()], base.loc, {
    projection: base.legacyProjection,
    ...(base.legacyText ? { text: base.legacyText } : {}),
  });
}

/**
 * Entries alone have no map which the map of the base could join, and it must not join the last
 * entry. An empty map keeps the place of the base map.
 */
function withPlaceForMap(node: ValueNode): ValueNode {
  return replaceFields(node as ObjectValueNode, 'items', (field) => {
    // The parser gives folded entries as a list
    const list = field.value as ArrayValueNode;
    const value = createValueNode({}, list.loc);
    const element = { type: 'ArrayElementNode' as const, value, loc: list.loc };
    return { ...list, elements: [...list.elements, element] };
  });
}

/**
 * The node of an `@extend` with a path, and the field with its dash entries when the merge keeps
 * them apart from the node.
 */
function extensionNodes(
  incoming: BlockBody,
  incomingContent: BlockContent,
  baseContent: BlockContent,
  mergedContent: ObjectContent | MixedContent,
  path: readonly string[],
  joinsItems: boolean
): { incomingNode: ValueNode; listItems: ObjectFieldNode | undefined } {
  const written = blockBodyToValueNode(incoming, incomingContent);
  // In a text with fields the entries stay apart from `items`, so nothing is joined
  const hasText = isNodeOfType(authoredValueAtPath(baseContent, path, joinsItems), 'MixedContent');
  // Below a list `items` the entries are entries of the list, and the fields are for its element
  const beside = contentBesideEntries(incoming, incomingContent, baseContent, path);
  const isBesideList =
    joinsItems &&
    'listItems' in beside &&
    beside.listItems !== undefined &&
    path.at(-1) === 'items' &&
    itemsPartIndex(authoredValueAtPath(baseContent, path)) >= 0;
  const isSetApart = joinsItems && beside !== incomingContent;
  // A text next to the entries keeps them apart from the map of the base
  const hasNewText =
    isSetApart &&
    isNodeOfType(authoredValueAtPath(mergedContent, path, joinsItems), 'MixedContent') &&
    !hasText;
  if (isBesideList || hasNewText || (isSetApart && hasText)) {
    // The parser can give the entries as the field `items`, which the statement does not have
    const isFolded = beside !== incomingContent && written.type === 'ObjectValueNode';
    const incomingNode: ValueNode = isFolded
      ? { ...written, fields: written.fields.filter((field) => field.name !== 'items') }
      : written;
    return { incomingNode, listItems: entriesField(incoming) };
  }
  if (hasText) {
    return { incomingNode: written, listItems: separateEntries(incoming, incomingContent) };
  }
  // A property of a skill can replace the entries, then its node is the written one
  const isJoined = Array.isArray(
    authoredValueAtPath(mergedContent, [...path, 'items'], joinsItems)
  );
  const joined = isJoined ? joinListEntries(written, incoming, incomingContent) : written;
  const incomingNode = isJoined && isSetApart ? withPlaceForMap(joined) : joined;
  return { incomingNode, listItems: undefined };
}

/** @internal Used by the resolver for block composition. */
export function reconcileBlockBodyAtPath(
  baseBody: BlockBody | undefined,
  incomingBody: BlockBody | undefined,
  baseContent: BlockContent,
  incomingContent: BlockContent,
  mergedContent: BlockContent,
  path: readonly string[],
  joinsItems = true
): BlockBody {
  const incoming = incomingBody ?? blockContentToBody(incomingContent);
  const base = withRootEntries(
    baseBody ?? blockContentToBody(baseContent),
    incoming,
    incomingContent,
    path
  );
  const rootName = path[0];
  const originalRoot =
    rootName === undefined
      ? undefined
      : [...base.entries]
          .reverse()
          .find(
            (entry): entry is FieldEntry => entry.type === 'FieldEntry' && entry.name === rootName
          );
  const reconciled = reconcileBlockBody(base, mergedContent);
  if (
    path.length === 0 ||
    (mergedContent.type !== 'ObjectContent' && mergedContent.type !== 'MixedContent')
  ) {
    return reconciled;
  }
  if (!rootName) return reconciled;
  const rootValue = mergedContent.properties[rootName];
  if (rootValue === undefined) return reconciled;
  const { incomingNode, listItems } = extensionNodes(
    incoming,
    incomingContent,
    baseContent,
    mergedContent,
    path,
    joinsItems
  );
  let lastRootIndex = -1;
  for (const [index, entry] of reconciled.entries.entries()) {
    if (entry.type === 'FieldEntry' && entry.name === rootName) {
      lastRootIndex = index;
    }
  }
  return createBlockBody(
    reconciled.entries.map((entry, index) =>
      entry.type === 'FieldEntry' && entry.name === rootName && index === lastRootIndex
        ? {
            ...deepClone(entry),
            value: mergeValueNodeAtPath(
              entry.value,
              incomingNode,
              path.slice(1),
              rootValue,
              originalRoot?.value,
              listItems
            ),
            loc: deepClone(originalRoot ? entry.loc : incomingNode.loc),
          }
        : deepClone(entry)
    ),
    reconciled.loc,
    {
      projection: reconciled.legacyProjection,
      ...(reconciled.legacyText ? { text: reconciled.legacyText } : {}),
    }
  );
}

export function createCanonicalBlock(
  name: string,
  body: BlockBody,
  loc: SourceLocation
): CanonicalBlock {
  const canonicalBody = deepClone(body) as BlockBody;
  return deepFreeze<CanonicalBlock>({
    type: 'CanonicalBlock',
    name,
    body: canonicalBody,
    content: blockBodyToContent(canonicalBody),
    loc: deepClone(loc),
  });
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function updateCanonicalBlockBody(block: CanonicalBlock, body: BlockBody): CanonicalBlock {
  const requestedProjection = body.legacyProjection ?? block.body.legacyProjection;
  const contentEntries = body.entries.filter((entry) => entry.type !== 'PresentationEntry');
  const projection =
    requestedProjection === 'ArrayContent' &&
    !contentEntries.every((entry) => entry.type === 'ListEntry')
      ? undefined
      : requestedProjection === 'TextContent' &&
          !contentEntries.every((entry) => entry.type === 'TextEntry')
        ? undefined
        : requestedProjection;
  return createCanonicalBlock(
    block.name,
    createBlockBody(body.entries, body.loc, {
      projection,
      ...(body.legacyText ? { text: body.legacyText } : {}),
    }),
    block.loc
  );
}

export function createCanonicalExtendBlock(
  targetPath: string,
  body: BlockBody,
  replacements: readonly ReplaceModifier[] | undefined,
  loc: SourceLocation
): CanonicalExtendBlock {
  const canonicalBody = deepClone(body) as BlockBody;
  const extension: CanonicalExtendBlock = {
    type: 'CanonicalExtendBlock',
    targetPath,
    body: canonicalBody,
    content: blockBodyToContent(canonicalBody),
    loc: deepClone(loc),
  };
  if (replacements && replacements.length > 0) {
    return deepFreeze({
      ...extension,
      replacements: deepClone(replacements),
    });
  }
  return deepFreeze(extension);
}

export function createCanonicalOverrideBlock(
  targetPath: string,
  replacement: OverrideReplacement,
  loc: SourceLocation
): CanonicalOverrideBlock {
  return deepFreeze({
    type: 'CanonicalOverrideBlock',
    targetPath,
    replacement: deepClone(replacement),
    loc: deepClone(loc),
  });
}

export function createCanonicalProgram(options: CanonicalProgramOptions): CanonicalProgram {
  const operations = deepClone(options.operations) as ProgramOperation[];
  const inherit = operations.find(
    (operation) => operation.type === 'InheritOperation'
  )?.declaration;
  const uses = operations
    .filter((operation) => operation.type === 'UseOperation')
    .map((operation) => operation.declaration);
  const blocks = operations
    .filter((operation) => operation.type === 'BlockOperation')
    .map((operation) => operation.block);
  const extensions = operations
    .filter((operation) => operation.type === 'ExtendOperation')
    .map((operation) => operation.extension);
  const overrides = operations
    .filter((operation) => operation.type === 'OverrideOperation')
    .map((operation) => operation.override);

  const program: CanonicalProgram = {
    type: 'CanonicalProgram',
    uses,
    blocks,
    extends: extensions,
    overrides,
    operations,
    loc: deepClone(options.loc),
  };
  return deepFreeze({
    ...program,
    ...(options.meta ? { meta: deepClone(options.meta) } : {}),
    ...(inherit ? { inherit } : {}),
    ...(options.agentProvenance ? { agentProvenance: deepClone(options.agentProvenance) } : {}),
    ...(options.syntaxFeatures ? { syntaxFeatures: deepClone(options.syntaxFeatures) } : {}),
  });
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function updateCanonicalProgramOperations(
  program: CanonicalProgram,
  operations: readonly ProgramOperation[]
): CanonicalProgram {
  return createCanonicalProgram({
    ...(program.meta ? { meta: program.meta } : {}),
    operations,
    ...(program.agentProvenance ? { agentProvenance: program.agentProvenance } : {}),
    ...(program.syntaxFeatures ? { syntaxFeatures: program.syntaxFeatures } : {}),
    loc: program.loc,
  });
}

export function isCanonicalProgram(program: ProgramInput): program is CanonicalProgram {
  return program.type === 'CanonicalProgram';
}

export function isCanonicalBlock(block: BlockInput): block is CanonicalBlock {
  return block.type === 'CanonicalBlock';
}

function normalizeBlock(block: Block): CanonicalBlock {
  const body = block.canonicalBody
    ? reconcileBlockBody(block.canonicalBody, block.content)
    : blockContentToBody(block.content);
  return createCanonicalBlock(block.name, body, block.loc);
}

function normalizeExtension(extension: ExtendBlock): CanonicalExtendBlock {
  const body = extension.canonicalBody
    ? reconcileBlockBody(extension.canonicalBody, extension.content)
    : blockContentToBody(extension.content);
  return createCanonicalExtendBlock(
    extension.targetPath,
    body,
    extension.replacements,
    extension.loc
  );
}

function normalizeOverride(override: OverrideBlock): CanonicalOverrideBlock {
  return createCanonicalOverrideBlock(override.targetPath, override.replacement, override.loc);
}

export function normalizeProgram(input: ProgramInput): CanonicalProgram {
  if (isCanonicalProgram(input)) {
    return createCanonicalProgram({
      ...(input.meta ? { meta: input.meta } : {}),
      operations: input.operations,
      ...(input.agentProvenance ? { agentProvenance: input.agentProvenance } : {}),
      ...(input.syntaxFeatures ? { syntaxFeatures: input.syntaxFeatures } : {}),
      loc: input.loc,
    });
  }

  const operations: ProgramOperation[] = [];
  if (input.inherit) {
    operations.push({
      type: 'InheritOperation',
      declaration: deepClone(input.inherit),
      sourceLayerId: input.inherit.loc.file,
      loc: deepClone(input.inherit.loc),
    });
  }
  for (const declaration of input.uses) {
    operations.push({
      type: 'UseOperation',
      declaration: deepClone(declaration),
      sourceLayerId: declaration.loc.file,
      loc: deepClone(declaration.loc),
    });
  }
  for (const block of input.blocks) {
    operations.push({
      type: 'BlockOperation',
      block: normalizeBlock(block),
      sourceLayerId: block.loc.file,
      loc: deepClone(block.loc),
    });
  }
  for (const extension of input.extends) {
    operations.push({
      type: 'ExtendOperation',
      extension: normalizeExtension(extension),
      sourceLayerId: extension.loc.file,
      loc: deepClone(extension.loc),
    });
  }
  for (const override of input.overrides ?? []) {
    operations.push({
      type: 'OverrideOperation',
      override: normalizeOverride(override),
      sourceLayerId: override.loc.file,
      loc: deepClone(override.loc),
    });
  }
  // Keep loop formatting aligned with main's canonical formatter output.
  // prettier-ignore
  for (let start = 0; start < operations.length; ) {
    let end = start + 1;
    while (
      end < operations.length &&
      operations[end]!.sourceLayerId === operations[start]!.sourceLayerId
    ) {
      end += 1;
    }
    const sourceRun = operations.slice(start, end);
    sourceRun.sort((left, right) => (left.loc.offset ?? 0) - (right.loc.offset ?? 0));
    operations.splice(start, sourceRun.length, ...sourceRun);
    start = end;
  }
  return createCanonicalProgram({
    meta: input.meta,
    operations,
    ...(input.agentProvenance ? { agentProvenance: input.agentProvenance } : {}),
    syntaxFeatures: input.syntaxFeatures,
    loc: input.loc,
  });
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function getCanonicalBlocks(input: ProgramInput): readonly CanonicalBlock[] {
  return normalizeProgram(input).blocks;
}

/**
 * Project a canonical block to the legacy `Block` shape.
 *
 * Compatibility projection. It may be removed in a later major version.
 */
export function toLegacyBlock(block: CanonicalBlock, options: LegacyProjectionOptions = {}): Block {
  const legacy: Block = {
    type: 'Block',
    name: block.name,
    content: blockBodyToContent(block.body),
    loc: deepClone(block.loc),
  };
  if (options.preserveCanonicalBody) {
    legacy.canonicalBody = deepClone(block.body) as BlockBody;
  }
  return legacy;
}

/**
 * Project a canonical program to the legacy `Program` shape.
 *
 * Compatibility projection. It may be removed in a later major version.
 */
export function toLegacyProgram(
  program: CanonicalProgram,
  options: LegacyProjectionOptions = {}
): Program {
  const legacy: Program = {
    type: 'Program',
    uses: program.uses.map((declaration) => deepClone(declaration) as UseDeclaration),
    blocks: program.blocks.map((block) => toLegacyBlock(block, options)),
    extends: program.extends.map((extension) => {
      const result: ExtendBlock = {
        type: 'ExtendBlock',
        targetPath: extension.targetPath,
        content: blockBodyToContent(extension.body),
        loc: deepClone(extension.loc),
      };
      if (options.preserveCanonicalBody) {
        result.canonicalBody = deepClone(extension.body) as BlockBody;
      }
      if (extension.replacements) {
        result.replacements = extension.replacements.map(
          (replacement) => deepClone(replacement) as ReplaceModifier
        );
      }
      return result;
    }),
    overrides: (program.overrides ?? []).map((override) => ({
      type: 'OverrideBlock',
      targetPath: override.targetPath,
      replacement: deepClone(override.replacement) as OverrideReplacement,
      loc: deepClone(override.loc),
    })),
    loc: deepClone(program.loc),
  };
  if (program.meta) legacy.meta = deepClone(program.meta) as MetaBlock;
  if (program.inherit) {
    legacy.inherit = deepClone(program.inherit) as InheritDeclaration;
  }
  if (program.syntaxFeatures) {
    legacy.syntaxFeatures = program.syntaxFeatures.map(
      (usage) => deepClone(usage) as SyntaxFeatureUsage
    );
  }
  if (program.agentProvenance) {
    legacy.agentProvenance = program.agentProvenance.map(
      (entry) => deepClone(entry) as AgentProvenance
    );
  }
  return legacy;
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function getBlockProperties(block: BlockInput): Record<string, Value> {
  const content = isCanonicalBlock(block) ? blockBodyToContent(block.body) : block.content;
  if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
    return deepClone(content.properties);
  }
  return {};
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function getBlockText(block: BlockInput): string | undefined {
  const content = isCanonicalBlock(block) ? blockBodyToContent(block.body) : block.content;
  if (content.type === 'TextContent') return content.value;
  if (content.type === 'MixedContent') return content.text?.value;
  return undefined;
}

/**
 * @internal Form editor helper, not used outside this package.
 */
export function getBlockItems(block: BlockInput): Value[] {
  const content = isCanonicalBlock(block) ? blockBodyToContent(block.body) : block.content;
  if (content.type === 'ArrayContent') return deepClone(content.elements);
  if ((content.type === 'ObjectContent' || content.type === 'MixedContent') && content.listItems) {
    return deepClone(content.listItems);
  }
  if (
    (content.type === 'ObjectContent' || content.type === 'MixedContent') &&
    Array.isArray(content.properties['items'])
  ) {
    return deepClone(content.properties['items']);
  }
  return [];
}

/** @internal Used by the resolver for block composition. */
export function getInlineUses(block: BlockInput): InlineUseDeclaration[] {
  const content = isCanonicalBlock(block) ? blockBodyToContent(block.body) : block.content;
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return [];
  return (content.inlineUses ?? []).map((declaration) => deepClone(declaration));
}
