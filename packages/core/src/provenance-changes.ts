import type { Block, BlockBody, RemovedValue, SourceLocation, ValueNode } from './types/index.js';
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
  /** Where the value of each path is written after the statement, as the AST says */
  readonly places: ReadonlyMap<string, SourceLocation>;
  /** The new paths of the texts, numbers and so on which are other ones now */
  readonly changed: ReadonlySet<string>;
  /** List items to which a merge gave the place of another item */
  readonly misplaced: readonly MisplacedItem[];
}

/**
 * A list item with the place of another one. A merge can match the items of a list by their
 * index only.
 *
 * @internal Shared by the resolvers.
 */
export interface MisplacedItem {
  readonly path: string;
  /** The path which it had before. An item of the statement has none */
  readonly from?: string;
  /** The value as a text, to find it in the statement */
  readonly text: string;
}

/** A list item, a field or a text of a block. */
interface Part {
  readonly loc: SourceLocation;
  readonly value?: ValueNode;
  /** What an item or a text says, to find it again */
  readonly text?: string;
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

/** Each value below the path. */
function collectParts(parts: Parts, path: string, found: Map<string, Part>): void {
  parts.texts.forEach((text, index) => found.set(`${path}.text[${index}]`, text));
  const nested: [string, Part][] = [
    ...parts.items.map((item, index): [string, Part] => [`${path}[${index}]`, item]),
    ...[...parts.fields].map(([name, field]): [string, Part] => [`${path}.${name}`, field]),
  ];
  for (const [nestedPath, part] of nested) {
    found.set(nestedPath, part);
    collectParts(partsOfValue(part.value), nestedPath, found);
  }
}

/** The place of each value below the path. */
function placesBelow(parts: Parts, path: string): Map<string, SourceLocation> {
  const found = new Map<string, Part>();
  collectParts(parts, path, found);
  return new Map([...found].map(([nestedPath, { loc }]) => [nestedPath, loc]));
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

/** Whether both are maps with a field of the same name. */
function hasSameField(before: Part, after: Part): boolean {
  const names = partsOfValue(before.value).fields;
  return [...partsOfValue(after.value).fields.keys()].some((name) => names.has(name));
}

/** The indexes of the parts by each of their keys. */
function indexBy(
  parts: readonly Part[],
  keysOf: (part: Part) => readonly string[]
): Map<string, number[]> {
  const indexes = new Map<string, number[]>();
  parts.forEach((part, index) => {
    for (const key of new Set(keysOf(part))) {
      const same = indexes.get(key);
      if (same) same.push(index);
      else indexes.set(key, [index]);
    }
  });
  return indexes;
}

const textKeys = ({ text }: Part): string[] => [text!];

/** What an item is found by, the best one first. */
const ITEM_KEYS: readonly ((part: Part) => string[])[] = [
  ({ loc, text }) => [`${sourceKey(loc)}\0${text}`],
  textKeys,
  // A merge made the second map from the first one when a field stayed at its place
  ({ value }) => fieldSources(value),
];

/**
 * The index of each item in the new list, or -1.
 *
 * An item is found by its place and its value first, so two equal texts keep their own places.
 * Then by its value, as a merge can keep the copy of the other file. A changed text is another
 * item. A changed map is the one which still has a field of the old one, or which is at the same
 * index and has a field of the same name.
 */
function matchItems(before: readonly Part[], after: readonly Part[]): number[] {
  const found = before.map(() => -1);
  const taken = new Set<number>();
  const take = (from: number, to: number | undefined): void => {
    if (to === undefined) return;
    found[from] = to;
    taken.add(to);
  };
  for (const keysOf of ITEM_KEYS) {
    const indexes = indexBy(after, keysOf);
    before.forEach((item, from) => {
      if (found[from] !== -1) return;
      const free = keysOf(item).flatMap((key) => {
        const same = indexes.get(key) ?? [];
        // A taken index never gets free again, so nobody has to look at it twice
        while (same.length > 0 && taken.has(same[0]!)) same.shift();
        return same.slice(0, 1);
      });
      take(from, free.length > 0 ? Math.min(...free) : undefined);
    });
  }
  before.forEach((item, index) => {
    const candidate = after[index];
    if (found[index] !== -1 || !candidate || taken.has(index)) return;
    if (hasSameField(item, candidate)) take(index, index);
  });
  // An equal item which the list has only once now is still there
  const texts = indexBy(after, textKeys);
  return found.map((index, from) =>
    index < 0 ? (texts.get(before[from]!.text!)?.[0] ?? -1) : index
  );
}

/** The items of the new list which have the place of another item of the old list. */
function misplacedItems(before: readonly Part[], after: readonly Part[]): Set<number> {
  const textsAt = new Map<string, Set<string>>();
  for (const { loc, text } of before) {
    const key = sourceKey(loc);
    textsAt.set(key, (textsAt.get(key) ?? new Set()).add(text!));
  }
  return new Set(
    after.flatMap(({ loc, text }, index) => {
      const texts = textsAt.get(sourceKey(loc));
      return texts && !texts.has(text!) ? [index] : [];
    })
  );
}

/** The changes of all blocks, to which each comparison adds. */
interface FoundChanges {
  readonly moved: Map<string, string | undefined>;
  readonly removed: LostValue[];
  readonly changed: Set<string>;
  readonly misplaced: MisplacedItem[];
}

const isScalar = ({ value }: Part): boolean =>
  value !== undefined && value.type !== 'ArrayValueNode' && value.type !== 'ObjectValueNode';

/** Whether one of them is a text, a number and so on, and the other one is not the same. */
function isOtherScalar(before: Part, after: Part): boolean {
  if (!isScalar(before) && !isScalar(after)) return false;
  const [old, now] = [before, after].map(({ value }) => JSON.stringify(valueNodeToValue(value!)));
  return old !== now;
}

class BlockComparison {
  /** The paths of the values which are written at a place, after the statement */
  private readonly pathsAt = new Map<string, string[]>();
  /** The items which are known to be other ones of the old list */
  private readonly taken = new Set<string>();

  constructor(
    private readonly found: FoundChanges,
    places: ReadonlyMap<string, SourceLocation>
  ) {
    for (const [path, loc] of places) {
      const key = sourceKey(loc);
      const paths = this.pathsAt.get(key);
      if (paths) paths.push(path);
      else this.pathsAt.set(key, [path]);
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
    if (isOtherScalar(before, after)) this.found.changed.add(newPath);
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
    const fromOf = new Map(found.map((to, from) => [to, from]));
    this.findMisplaced(before, after, fromOf, { path, newPath });
    for (const to of found) this.taken.add(`${newPath}[${to}]`);
    found.forEach((to, from) => {
      const itemPath = `${path}[${from}]`;
      if (to < 0) {
        this.lose(before[from]!, itemPath, newPath);
        return;
      }
      const newItemPath = `${newPath}[${to}]`;
      this.found.moved.set(itemPath, newItemPath);
      this.compareValues(before[from]!, after[to]!, itemPath, newItemPath);
    });
  }

  private findMisplaced(
    before: readonly Part[],
    after: readonly Part[],
    fromOf: ReadonlyMap<number, number>,
    { path, newPath }: { path: string; newPath: string }
  ): void {
    for (const to of misplacedItems(before, after)) {
      const { text } = after[to]!;
      const from = fromOf.get(to) ?? -1;
      // A changed map keeps the places of its other fields
      if (from >= 0 && before[from]!.text !== text) continue;
      this.found.misplaced.push({
        path: `${newPath}[${to}]`,
        ...(from >= 0 ? { from: `${path}[${from}]` } : {}),
        text: text!,
      });
    }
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
      this.found.moved.set(textPath, `${path}.text[${to}]`);
    });
  }

  /** The value has another path when a merge changed the shape around it. Else it is gone. */
  private lose(part: Part, path: string, parent: string): void {
    const paths = this.pathsAt.get(sourceKey(part.loc)) ?? [];
    const [other, ...more] = paths.filter((candidate) => !this.taken.has(candidate));
    this.found.moved.set(path, more.length === 0 ? other : undefined);
    if (other === undefined) this.found.removed.push({ path, source: deepClone(part.loc), parent });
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
  const found: FoundChanges = {
    moved: new Map(),
    removed: [],
    changed: new Set(),
    misplaced: [],
  };
  const places = new Map<string, SourceLocation>();
  const seen = new Set<string>();
  for (const block of before) {
    const { name } = block;
    const changed = after.find((candidate) => candidate.name === name);
    // Of two blocks with the same name only the first one is used
    const isFirst = !seen.has(name);
    seen.add(name);
    if (!isFirst || !changed || changed === block) continue;
    const parts = partsOfBody(bodyOf(changed));
    const blockPlaces = placesOf(name, bodyOf(changed)).set(name, changed.loc);
    for (const [path, loc] of blockPlaces) places.set(path, loc);
    const comparison = new BlockComparison(found, blockPlaces);
    comparison.compare(partsOfBody(bodyOf(block)), parts, name, name);
  }
  return { ...found, places };
}

/**
 * The place of each value of a block, by its path.
 *
 * @internal Used by the history.
 */
export function placesOf(name: string, body: BlockBody): Map<string, SourceLocation> {
  return placesBelow(partsOfBody(body), name);
}

/** Adds the paths of the fields which are no list, and of the ones in their maps. */
function collectSingleFields({ fields }: Parts, path: string, found: Set<string>): void {
  for (const [name, { value }] of fields) {
    if (value?.type === 'ArrayValueNode') continue;
    found.add(`${path}.${name}`);
    collectSingleFields(partsOfValue(value), `${path}.${name}`, found);
  }
}

/**
 * The fields of a block of which a merge keeps one value, such as a text or a number, and the
 * maps which hold them. A merge joins lists, so these and the values in them are left out.
 *
 * @internal Used by the history.
 */
export function singleFieldsOf(block: Block): Set<string> {
  const found = new Set<string>();
  collectSingleFields(partsOfBody(bodyOf(block)), block.name, found);
  return found;
}

/** Data which a value has next to what somebody wrote. */
const isWritten = (name: string, value: unknown): unknown =>
  isInternalProperty(name) || name === 'loc' ? undefined : value;

/**
 * The values of blocks by their path, each block read when it is asked for.
 *
 * @internal Used by the history.
 */
export class PlacedValues {
  private readonly blocks = new Map<string, Map<string, Part>>();

  constructor(private readonly source: readonly Block[]) {}

  placeOf(path: string): SourceLocation | undefined {
    return this.partsOf(path).get(path)?.loc;
  }

  /** The value as a text. The places in it do not count. */
  textOf(path: string): string | undefined {
    const part = this.partsOf(path).get(path);
    if (!part) return undefined;
    return part.value ? JSON.stringify(valueNodeToValue(part.value), isWritten) : part.text;
  }

  /** The places of the values at and below a path, by the rest of their paths. */
  below(path: string): [string, SourceLocation][] {
    const parts = this.partsOf(path);
    const part = parts.get(path);
    if (!part) return [];
    return [['', part.loc], ...placesBelow(partsOfValue(part.value), '')];
  }

  private partsOf(path: string): Map<string, Part> {
    const name = path.split(/[.[]/)[0]!;
    const known = this.blocks.get(name);
    if (known) return known;
    const parts = new Map<string, Part>();
    const block = this.source.find((candidate) => candidate.name === name);
    if (block) {
      const body = partsOfBody(bodyOf(block));
      const text = JSON.stringify(
        [...body.items, ...body.texts, ...body.fields.values()],
        isWritten
      );
      parts.set(name, { loc: block.loc, text });
      collectParts(body, name, parts);
    }
    this.blocks.set(name, parts);
    return parts;
  }
}

/**
 * The canonical body of a block.
 *
 * @internal Used by the history.
 */
export function bodyOf(block: Block): BlockBody {
  return block.canonicalBody ?? blockContentToBody(block.content);
}

/**
 * The path after the statement. Nothing when the value at the path is gone.
 *
 * @internal Used by the history.
 */
export function movedPath(path: string, moved: ProvenanceChanges['moved']): string | undefined {
  for (let end = path.length; end > 0; end--) {
    if (end < path.length && !'.['.includes(path.charAt(end))) continue;
    const start = path.slice(0, end);
    if (!moved.has(start)) continue;
    const target = moved.get(start);
    return target === undefined ? undefined : target + path.slice(end);
  }
  return path;
}
