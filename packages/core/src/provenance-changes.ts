import type {
  Block,
  BlockBody,
  CanonicalBlock,
  ProgramOperation,
  ProvenanceEntry,
  ProvenanceEvent,
  ProvenanceOperation,
  RemovedValue,
  SourceLocation,
  ValueNode,
} from './types/index.js';
import { blockContentToBody, isMixedContentNode } from './canonical-ast.js';
import { isInternalProperty, sourceKey, valueNodeToValue } from './provenance-nodes.js';
import { deepClone } from './utils/index.js';

/**
 * A value which a statement took away.
 *
 * @internal Shared by the resolvers.
 */
export interface LostValue extends RemovedValue {
  /** Path of the value which had it, as it is after the statement */
  readonly parent: string;
}

/**
 * How a statement changed the places of the values in the blocks.
 *
 * @internal Shared by the resolvers.
 */
export interface ProvenanceChanges {
  /** The new path of each list item, or nothing when it is gone */
  readonly moved: ReadonlyMap<string, string | undefined>;
  readonly removed: readonly LostValue[];
  /** Where the value of each path is written after the statement */
  readonly places: ReadonlyMap<string, SourceLocation>;
}

/** A list item, a field or a text of a block. */
interface Part {
  readonly loc: SourceLocation;
  readonly value?: ValueNode;
  /** What an item or a text says, to find it again */
  readonly text?: string;
}

function isIn(path: string, parent: string): boolean {
  if (path === parent) return true;
  return path.startsWith(parent) && '.['.includes(path.charAt(parent.length));
}

/** Where the items, the fields and the texts of a value or of a body are. */
interface Parts {
  readonly items: readonly Part[];
  readonly fields: ReadonlyMap<string, Part>;
  readonly texts: readonly Part[];
}

const NO_PARTS: Parts = { items: [], fields: new Map(), texts: [] };

function itemPart({ value, loc }: { value: ValueNode; loc: SourceLocation }): Part {
  return { value, loc, text: JSON.stringify(valueNodeToValue(value)) };
}

function fieldParts(
  fields: readonly { name: string; value: ValueNode; loc: SourceLocation }[]
): Map<string, Part> {
  return new Map(
    fields
      .filter(({ name }) => !isInternalProperty(name))
      .map(({ name, value, loc }) => [name, { value, loc }])
  );
}

function partsOfValue(node: ValueNode | undefined): Parts {
  if (node?.type === 'ArrayValueNode') return { ...NO_PARTS, items: node.elements.map(itemPart) };
  if (node?.type !== 'ObjectValueNode') return NO_PARTS;
  // A text with fields is a node with a type and a position, which nobody wrote
  const fields = isMixedContentNode(node)
    ? node.fields.filter(({ name }) => name !== 'type' && name !== 'loc')
    : node.fields;
  return { ...NO_PARTS, fields: fieldParts(fields) };
}

function partsOfBody(body: BlockBody): Parts {
  return {
    items: body.entries.filter((entry) => entry.type === 'ListEntry').map(itemPart),
    fields: fieldParts(body.entries.filter((entry) => entry.type === 'FieldEntry')),
    texts: body.entries
      .filter((entry) => entry.type === 'TextEntry')
      .map(({ loc, text }) => ({ loc, text })),
  };
}

/** The place of each value below the path. */
function collectPlaces(parts: Parts, path: string, places: Map<string, SourceLocation>): void {
  parts.texts.forEach(({ loc }, index) => places.set(`${path}.text[${index}]`, loc));
  const nested: [string, Part][] = [
    ...parts.items.map((item, index): [string, Part] => [`${path}[${index}]`, item]),
    ...[...parts.fields].map(([name, field]): [string, Part] => [`${path}.${name}`, field]),
  ];
  for (const [nestedPath, { loc, value }] of nested) {
    places.set(nestedPath, loc);
    collectPlaces(partsOfValue(value), nestedPath, places);
  }
}

/** The authored fields of a text with fields. */
function propertiesOf(part: Part): Part | undefined {
  if (part.value?.type !== 'ObjectValueNode' || !isMixedContentNode(part.value)) return undefined;
  return partsOfValue(part.value).fields.get('properties');
}

/** The places at which the fields of a map are written, also of the maps in it. */
function fieldSources(node: ValueNode | undefined): string[] {
  if (node?.type === 'ArrayValueNode') {
    return node.elements.flatMap((element) => fieldSources(element.value));
  }
  if (node?.type !== 'ObjectValueNode') return [];
  return node.fields.flatMap((field) => [sourceKey(field.loc), ...fieldSources(field.value)]);
}

/** Whether a merge made the second map from the first one: a field stayed at its place. */
function sharesField(before: Part, after: Part): boolean {
  const kept = new Set(fieldSources(before.value));
  return fieldSources(after.value).some((source) => kept.has(source));
}

/** Whether both are maps with a field of the same name. */
function hasSameField(before: Part, after: Part): boolean {
  const names = partsOfValue(before.value).fields;
  return [...partsOfValue(after.value).fields.keys()].some((name) => names.has(name));
}

/**
 * The index of each item in the new list, or -1.
 *
 * An item is found by its place and its value first, so two equal texts keep their own places.
 * Then by its value, as a merge can keep the copy of the other file. A changed text is another
 * item. A changed map is the one which still has a field of the old one, or which is at the same
 * index and has a field of the same name.
 */
function matchItems(before: readonly Part[], after: readonly Part[]): number[] {
  const isAt = (left: Part, right: Part): boolean => sourceKey(left.loc) === sourceKey(right.loc);
  const rules: ((left: Part, right: Part, from: number, to: number) => boolean)[] = [
    (left, right) => left.text === right.text && isAt(left, right),
    (left, right) => left.text === right.text,
    sharesField,
    (left, right, from, to) => from === to && hasSameField(left, right),
  ];
  const found = before.map(() => -1);
  const taken = new Set<number>();
  for (const rule of rules) {
    before.forEach((item, from) => {
      if (found[from] !== -1) return;
      const index = after.findIndex(
        (candidate, to) => !taken.has(to) && rule(item, candidate, from, to)
      );
      if (index < 0) return;
      found[from] = index;
      taken.add(index);
    });
  }
  // An equal item which the list has only once now is still there
  return found.map((index, from) =>
    index < 0 ? after.findIndex(({ text }) => text === before[from]!.text) : index
  );
}

class BlockComparison {
  /** The paths of the values which are written at a place, after the statement */
  private readonly pathsAt = new Map<string, string[]>();
  /** The items which are known to be other ones of the old list */
  private readonly taken = new Set<string>();

  constructor(
    private readonly moved: Map<string, string | undefined>,
    private readonly removed: LostValue[],
    places: ReadonlyMap<string, SourceLocation>
  ) {
    for (const [path, loc] of places) {
      const key = sourceKey(loc);
      this.pathsAt.set(key, [...(this.pathsAt.get(key) ?? []), path]);
    }
  }

  compare(before: Parts, after: Parts, path: string, newPath: string): void {
    this.compareItems(before.items, after.items, path, newPath);
    this.compareTexts(before.texts, after.texts, path);
    for (const [name, field] of before.fields) {
      const kept = after.fields.get(name);
      if (kept) this.compareValues(field, kept, `${path}.${name}`, `${newPath}.${name}`);
      else this.lose(field, `${path}.${name}`, newPath);
    }
  }

  private compareValues(before: Part, after: Part, path: string, newPath: string): void {
    const [old, now] = [propertiesOf(before), propertiesOf(after)];
    // A merge can put the fields of a map next to a text, or take the text away from them
    const from = old && !now ? { part: old, path: `${path}.properties` } : { part: before, path };
    const isWrapped = now !== undefined && !old && before.value?.type === 'ObjectValueNode';
    const to = isWrapped
      ? { part: now, path: `${newPath}.properties` }
      : { part: after, path: newPath };
    this.compare(partsOfValue(from.part.value), partsOfValue(to.part.value), from.path, to.path);
  }

  private compareItems(
    before: readonly Part[],
    after: readonly Part[],
    path: string,
    newPath: string
  ): void {
    const found = matchItems(before, after);
    for (const to of found) this.taken.add(`${newPath}[${to}]`);
    found.forEach((to, from) => {
      const itemPath = `${path}[${from}]`;
      if (to < 0) {
        this.lose(before[from]!, itemPath, newPath);
        return;
      }
      const newItemPath = `${newPath}[${to}]`;
      this.moved.set(itemPath, newItemPath);
      this.compareValues(before[from]!, after[to]!, itemPath, newItemPath);
    });
  }

  /** A new text replaces the old one, so a text is only lost when the block has none after it. */
  private compareTexts(before: readonly Part[], after: readonly Part[], path: string): void {
    before.forEach((text, from) => {
      const textPath = `${path}.text[${from}]`;
      if (after.length === 0) {
        this.lose(text, textPath, path);
        return;
      }
      const same = after.findIndex(({ loc }) => sourceKey(loc) === sourceKey(text.loc));
      const holder = after.findIndex((candidate) => candidate.text!.includes(text.text!));
      const to = [same, holder, Math.min(from, after.length - 1)].find((index) => index >= 0);
      this.moved.set(textPath, `${path}.text[${to}]`);
    });
  }

  /** The value has another path when a merge changed the shape around it. Else it is gone. */
  private lose(part: Part, path: string, parent: string): void {
    const paths = this.pathsAt.get(sourceKey(part.loc)) ?? [];
    const [other, ...more] = paths.filter((candidate) => !this.taken.has(candidate));
    this.moved.set(path, more.length === 0 ? other : undefined);
    if (other === undefined) this.removed.push({ path, source: deepClone(part.loc), parent });
  }
}

/**
 * Compare the blocks before and after a statement. The history of a list item follows it to its
 * new index, and what the statement took away is known.
 *
 * @internal Shared by the resolvers.
 */
export function compareProvenance(
  before: readonly Block[],
  after: readonly Block[]
): ProvenanceChanges {
  const moved = new Map<string, string | undefined>();
  const removed: LostValue[] = [];
  const places = new Map<string, SourceLocation>();
  const seen = new Set<string>();
  for (const block of before) {
    const { name } = block;
    const changed = after.find((candidate) => candidate.name === name);
    if (!changed || changed === block || seen.has(name)) continue;
    seen.add(name);
    const parts = partsOfBody(bodyOf(changed));
    const blockPlaces = placesOf(name, bodyOf(changed)).set(name, changed.loc);
    for (const [path, loc] of blockPlaces) places.set(path, loc);
    const comparison = new BlockComparison(moved, removed, blockPlaces);
    comparison.compare(partsOfBody(bodyOf(block)), parts, name, name);
  }
  return { moved, removed, places };
}

function placesOf(name: string, body: BlockBody): Map<string, SourceLocation> {
  const places = new Map<string, SourceLocation>();
  collectPlaces(partsOfBody(body), name, places);
  return places;
}

function bodyOf(block: Block): BlockBody {
  return block.canonicalBody ?? blockContentToBody(block.content);
}

/** The path after the statement. Nothing when the value at the path is gone. */
function movedPath(path: string, moved: ProvenanceChanges['moved']): string | undefined {
  for (let end = path.length; end > 0; end--) {
    if (end < path.length && !'.['.includes(path.charAt(end))) continue;
    const start = path.slice(0, end);
    if (!moved.has(start)) continue;
    const target = moved.get(start);
    return target === undefined ? undefined : target + path.slice(end);
  }
  return path;
}

/** The entries or events at their paths after a statement, without those of values which are gone. */
function followProvenance<T extends ProvenanceEntry | ProvenanceEvent>(
  items: readonly T[],
  { moved }: ProvenanceChanges
): T[] {
  if (moved.size === 0) return [...items];
  return items.flatMap((item) => {
    const path = movedPath(item.path, moved);
    if (path === undefined) return [];
    return [path === item.path ? item : { ...item, path }];
  });
}

/**
 * The statement which made the changes.
 *
 * @internal Shared by the resolvers.
 */
export interface ChangingStatement {
  readonly operation: Exclude<ProvenanceOperation, 'compose' | 'generated'>;
  /** Where it is written. Without it, the place of the value which is there now */
  readonly source?: SourceLocation;
  /** The block which it writes */
  readonly block?: WrittenBlock;
}

/**
 * A block as its file has it.
 *
 * @internal Shared by the resolvers.
 */
export type WrittenBlock = Pick<CanonicalBlock, 'name' | 'body'>;

/**
 * Where the values of the blocks of a file are written. A later `@extend` gives a value its own
 * place, so {@link collectProvenance} takes the declaration from here.
 *
 * @param written - The blocks as the file has them
 * @param after - The blocks after they were merged
 *
 * @internal Shared by the resolvers.
 */
export function collectDeclaredEvents(
  written: readonly WrittenBlock[],
  after: readonly Block[]
): ProvenanceEvent[] {
  return written.flatMap(({ name, body }) => {
    const own = new Set([...placesOf(name, body).values()].map(sourceKey));
    return after
      .filter((block) => block.name === name)
      .flatMap((block) => [...placesOf(name, bodyOf(block))])
      .filter(([, source]) => own.has(sourceKey(source)))
      .map(([path, source]): ProvenanceEvent => {
        return { path, operation: 'declaration', action: 'selected', source };
      });
  });
}

/**
 * The `removed` steps of a statement. A value which is gone has no entry of its own, so the step
 * is on the value which had it and names the old path and place.
 *
 * @param changes - What the statement changed
 * @param statement - The statement
 * @param events - The events of an `@extend` or `@override`, whose details the steps take over
 *
 * @internal Shared by the resolvers.
 */
export function collectRemovedEvents(
  { removed, places }: ProvenanceChanges,
  { operation, source }: ChangingStatement,
  events: readonly ProvenanceEvent[] = []
): ProvenanceEvent[] {
  return removed.flatMap(({ parent, ...value }): ProvenanceEvent[] => {
    const [own] = events
      .filter((event) => event.operation === operation && isIn(parent, event.path))
      .sort((left, right) => right.path.length - left.path.length);
    const place = own?.source ?? source ?? places.get(parent);
    if (!place) return [];
    return [
      {
        path: parent,
        operation,
        action: 'removed',
        source: deepClone(place),
        ...(own?.strategy ? { strategy: own.strategy } : {}),
        ...(own?.target ? { target: own.target } : {}),
        removed: value,
      },
    ];
  });
}

const OPERATION_NAMES = {
  InheritOperation: 'inherit',
  UseOperation: 'use',
  ExtendOperation: 'extend',
  OverrideOperation: 'override',
} as const satisfies Partial<Record<ProgramOperation['type'], ProvenanceOperation>>;

/**
 * A statement as {@link followStatement} takes it. What a block takes away is told at the new
 * value, the block itself can be far above it.
 *
 * @internal Shared by the resolvers.
 */
export function changingStatement(statement: ProgramOperation): ChangingStatement {
  if (statement.type === 'BlockOperation') {
    return { operation: 'declaration', block: statement.block as WrittenBlock };
  }
  return { operation: OPERATION_NAMES[statement.type], source: statement.loc };
}

/**
 * The recorded entries and events of a file while its statements are applied.
 *
 * @internal Shared by the resolvers.
 */
export interface ProvenanceRecord {
  readonly inherited: ProvenanceEntry[];
  readonly events: ProvenanceEvent[];
}

function replaceAll<T>(list: T[], items: readonly T[]): void {
  list.length = 0;
  for (const item of items) list.push(item);
}

/**
 * Bring the record in line with the blocks after a statement, and add what it took away.
 * `resolveImports` and `resolveInherit` do this for their entries with {@link followImport}.
 *
 * @param record - The entries and events of the file so far
 * @param firstEvent - Index of the first event of this statement
 * @param blocks - The blocks before and after the statement
 * @param statement - The statement
 *
 * @internal Shared by the resolvers.
 */
export function followStatement(
  { inherited, events }: ProvenanceRecord,
  firstEvent: number,
  blocks: { readonly before: readonly Block[]; readonly after: readonly Block[] },
  statement: ChangingStatement
): void {
  const changes = compareProvenance(blocks.before, blocks.after);
  const own = events.slice(firstEvent);
  replaceAll(events, [
    ...followProvenance(events.slice(0, firstEvent), changes),
    ...own,
    ...(statement.block ? collectDeclaredEvents([statement.block], blocks.after) : []),
    ...collectRemovedEvents(changes, statement, own),
  ]);
  const isImport = statement.operation === 'inherit' || statement.operation === 'use';
  if (!isImport) replaceAll(inherited, followProvenance(inherited, changes));
}

/**
 * Bring the inherited entries in line with the blocks after an import.
 *
 * @param inherited - All entries, those of the import at the end
 * @param firstImported - Index of the first entry of the import
 * @param blocks - The imported blocks, and the blocks of the file before and after the import
 *
 * @internal Shared by the resolvers.
 */
export function followImport(
  inherited: ProvenanceEntry[],
  firstImported: number,
  blocks: {
    readonly imported: readonly Block[];
    readonly before: readonly Block[];
    readonly after: readonly Block[];
  }
): void {
  replaceAll(inherited, [
    ...followProvenance(
      inherited.slice(0, firstImported),
      compareProvenance(blocks.before, blocks.after)
    ),
    ...followProvenance(
      inherited.slice(firstImported),
      compareProvenance(blocks.imported, blocks.after)
    ),
  ]);
}
