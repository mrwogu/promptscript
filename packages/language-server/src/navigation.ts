import {
  getCanonicalBlockName,
  resolveAgentTargetPath,
  type BlockEntry,
  type CanonicalProgram,
  type DeepReadonly,
  type FieldEntry,
  type ObjectFieldNode,
  type PathReference,
} from '@promptscript/core';
import {
  parseForEditor,
  type EditorParseResult,
  type EditorToken,
  type NodeRanges,
  type OffsetRange,
} from '@promptscript/parser';

/** A name in the text: where it is written, and what it stands for. */
export interface NamePlace extends OffsetRange {
  /** The same for each place of one block, field or alias. */
  readonly key: number;
  /** The key of the block or field around a definition. */
  readonly parent?: number;
  /** False in the target of `@extend` and `@override`. */
  readonly isDefinition: boolean;
}

/** The path of an `@use` or `@inherit`. */
export interface ImportPlace extends OffsetRange {
  readonly path: DeepReadonly<PathReference>;
}

/** Everything in one text which leads somewhere, sorted by its place. */
export interface Navigation {
  readonly text: string;
  readonly names: readonly NamePlace[];
  readonly imports: readonly ImportPlace[];
  /** The keys of the names, which stay the same for a broken text. */
  readonly keys: ReadonlyMap<string, number>;
  /** False when the text has errors, so blocks can be missing. */
  readonly complete: boolean;
}

type Field = DeepReadonly<FieldEntry | ObjectFieldNode>;
type Entries = DeepReadonly<readonly BlockEntry[]>;

const byStart = (left: OffsetRange, right: OffsetRange): number => left.start - right.start;

/** The parents of names which are in no other one. */
const BLOCKS = 0;
const ALIASES = 1;

/** Targets with more names lead nowhere. Nobody writes them, and each name costs time. */
const MAX_TARGET_NAMES = 100;

/**
 * Gives each path of names a number. The text of a path would repeat the names above it, so a
 * small file with deep or long names could fill the memory.
 */
class KeyTable {
  readonly keys: Map<string, number>;

  constructor(known: ReadonlyMap<string, number> = new Map()) {
    this.keys = new Map(known);
  }

  keyOf(parent: number, name: string): number {
    const id = `${parent} ${name}`;
    const key = this.keys.get(id) ?? this.keys.size + 2;
    this.keys.set(id, key);
    return key;
  }

  /** The names directly below a parent whose key is in `known`. */
  namesBelow(parent: number, known: ReadonlySet<number>): string[] {
    const start = `${parent} `;
    return [...this.keys]
      .filter(([id, key]) => id.startsWith(start) && known.has(key))
      .map(([id]) => id.slice(start.length));
  }
}

/** The names of this file which change how the target of an `@extend` is read. */
interface TargetNames {
  readonly aliases: ReadonlySet<string>;
  readonly agents: Readonly<Record<string, true>>;
}

function targetNames(table: KeyTable, definitions: readonly NamePlace[]): TargetNames {
  const known = new Set(definitions.map(({ key }) => key));
  const agents = table.namesBelow(table.keyOf(BLOCKS, 'agents'), known);
  return {
    aliases: new Set(table.namesBelow(ALIASES, known)),
    agents: Object.fromEntries(agents.map((name) => [name, true])),
  };
}

/** The target of an `@extend` or `@override`, read as the resolver reads it. */
export interface Target {
  readonly parts: readonly string[];
  readonly isBehindAlias: boolean;
  /** The name of an agent and what follows it. "agents." before it can be left out. */
  readonly agentPath: readonly string[] | undefined;
}

function readTarget(targetPath: string, { aliases, agents }: TargetNames): Target | undefined {
  const [root, ...rest] = targetPath.split('.');
  if (rest.length >= MAX_TARGET_NAMES) return undefined;
  // The other name of a block goes before the name of an agent, but not before an alias
  const parts = [aliases.has(root!) ? root! : getCanonicalBlockName(root!), ...rest];
  // One name alone is a block, also when an alias has the same name
  const isBehindAlias = parts.length > 1 && aliases.has(root!);
  const agentsAt = parts[0] === 'agents' ? 0 : -1;
  const agentPath = isBehindAlias ? undefined : resolveAgentTargetPath(parts, agentsAt, '', agents);
  return { parts, isBehindAlias, agentPath };
}

/** Each `@extend` and `@override`. The parser gives both lists, and a place for each node. */
function operationsOf({ ast, ranges }: EditorParseResult): ({ targetPath: string } & NodeRanges)[] {
  return [...ast.extends, ...ast.overrides!].map(({ targetPath, loc }) => ({
    targetPath,
    ...ranges.get(loc.offset!)!,
  }));
}

/** The `@extend` or `@override` around an offset, but not for the word of the directive. */
export function targetAround(
  result: EditorParseResult,
  offset: number
): (Target & { isInBody: boolean }) | undefined {
  for (const { targetPath, full, body } of operationsOf(result)) {
    if (offset <= full.start + 1 || offset >= full.end) continue;
    const table = new KeyTable();
    const target = readTarget(targetPath, targetNames(table, readDefinitions(result, table)));
    return target && { ...target, isInBody: body !== undefined && offset > body.start };
  }
  return undefined;
}

const fieldsOf = (entries: Entries): Field[] =>
  entries.filter((entry) => entry.type === 'FieldEntry');

/** The bodies which can hold an `@use`. */
function bodiesOf({ blocks, extends: extensions, overrides = [] }: CanonicalProgram): Entries[] {
  return [
    ...[...blocks, ...extensions].map(({ body }) => body.entries),
    ...overrides.flatMap(({ replacement }) =>
      replacement.type === 'BlockReplacement' ? [replacement.body.entries] : []
    ),
  ];
}

/** Whether the name of a field starts here which is directly in a body, not in another field. */
export function isBodyField({ ast, ranges }: EditorParseResult, start: number): boolean {
  return bodiesOf(ast)
    .flatMap(fieldsOf)
    .some(({ loc }) => ranges.get(loc.offset!)!.name!.start === start);
}

function readImports({ ast, ranges }: EditorParseResult): ImportPlace[] {
  const inline = bodiesOf(ast)
    .flat()
    .flatMap((entry) => (entry.type === 'InlineUseEntry' ? [entry.declaration] : []));
  return [...(ast.inherit ? [ast.inherit] : []), ...ast.uses, ...inline].map(({ loc, path }) => ({
    ...ranges.get(loc.offset!)!.path!,
    path,
  }));
}

/** The names which this file gives: aliases, blocks and their fields. */
function readDefinitions({ ast, ranges }: EditorParseResult, table: KeyTable): NamePlace[] {
  const places: NamePlace[] = [];
  const add = (range: OffsetRange, key: number, parent?: number): void => {
    places.push({ ...range, key, parent, isDefinition: true });
  };
  const addFields = (fields: readonly Field[], parent: number): void => {
    for (const { name, value, loc } of fields) {
      const key = table.keyOf(parent, name);
      add(ranges.get(loc.offset!)!.name!, key, parent);
      if (value.type === 'ObjectValueNode') addFields(value.fields, key);
    }
  };

  for (const { alias, loc } of ast.uses) {
    if (alias !== undefined) add(ranges.get(loc.offset!)!.alias!, table.keyOf(ALIASES, alias));
  }
  for (const { name, body, loc } of ast.blocks) {
    const key = table.keyOf(BLOCKS, getCanonicalBlockName(name));
    add(ranges.get(loc.offset!)!.name!, key);
    addFields(fieldsOf(body.entries), key);
  }
  return places;
}

/** The names of `@extend` and `@override` targets. */
function readTargets(result: EditorParseResult, table: KeyTable, known: TargetNames): NamePlace[] {
  const { tokens } = result;
  const tokenAt = new Map(tokens.map(({ start }, at) => [start, at]));

  const placesOf = (
    names: readonly EditorToken[],
    { parts, isBehindAlias, agentPath }: Target
  ): NamePlace[] => {
    const root = parts[0]!;
    if (isBehindAlias) {
      let key = ALIASES;
      return names.map(({ start, end }, at) => {
        key = table.keyOf(key, parts[at]!);
        return { start, end, key, isDefinition: false };
      });
    }
    // The name of an agent can have dots
    const path = agentPath ? ['agents', ...agentPath] : parts;
    const places: NamePlace[] = [];
    let at = 0;
    let key = BLOCKS;
    for (const [depth, name] of path.entries()) {
      key = table.keyOf(key, name);
      if (depth === 0 && agentPath && root !== 'agents') continue;
      const width = name.split('.').length;
      const { start } = names[at]!;
      at += width;
      const { end } = names[at - 1]!;
      places.push({ start, end, key, isDefinition: false });
    }
    return places;
  };

  return operationsOf(result).flatMap(({ targetPath, name: target }) => {
    const read = readTarget(targetPath, known);
    if (!read) return [];
    const names: EditorToken[] = [];
    for (let at = tokenAt.get(target!.start)!; at < tokens.length; at++) {
      const token = tokens[at]!;
      if (token.end > target!.end) break;
      if (token.type !== 'Dot') names.push(token);
    }
    // A broken target can have more names than its path
    return names.length === read.parts.length ? placesOf(names, read) : [];
  });
}

/** Move a place of an older text into the new one. Nothing when the text there has changed. */
function moverBetween(before: string, after: string): (range: OffsetRange) => number | undefined {
  const shortest = Math.min(before.length, after.length);
  let same = 0;
  while (same < shortest && before[same] === after[same]) same++;
  let sameEnd = 0;
  while (
    sameEnd < shortest &&
    before[before.length - 1 - sameEnd] === after[after.length - 1 - sameEnd]
  ) {
    sameEnd++;
  }
  return ({ start, end }) => {
    if (end < same) return 0;
    // What stands before a name on its line says what the name is, so the whole line has to be there
    const shift = after.length - before.length;
    const line = before.lastIndexOf('\n', start - 1) + 1;
    const isLineStart = line + shift === 0 || after[line + shift - 1] === '\n';
    return line >= before.length - sameEnd && isLineStart ? shift : undefined;
  };
}

/** Whether a place still is code. In a comment or a text no token starts and ends there. */
function codeIn(tokens: readonly EditorToken[]): (range: OffsetRange) => boolean {
  const starts = new Set(tokens.map(({ start }) => start));
  const ends = new Set(tokens.map(({ end }) => end));
  return ({ start, end }) => starts.has(start) && ends.has(end);
}

/** The new places, and the older ones which are still code in the lines which did not change. */
function withKept<Place extends OffsetRange>(
  places: readonly Place[],
  older: readonly Place[],
  move: (range: OffsetRange) => number | undefined,
  isCode: (range: OffsetRange) => boolean
): Place[] {
  const sorted = [...places].sort(byStart);
  const kept: Place[] = [];
  let next = 0;
  for (const place of older) {
    const shift = move(place);
    if (shift === undefined) continue;
    const [start, end] = [place.start + shift, place.end + shift];
    while (next < sorted.length && sorted[next]!.end <= start) next++;
    const isNew = next === sorted.length || sorted[next]!.start >= end;
    if (isNew && isCode({ start, end })) kept.push({ ...place, start, end });
  }
  return [...sorted, ...kept].sort(byStart);
}

/** Where the directives start which are not in a block, unlike `@use` and `@header`. */
function sectionStarts(text: string, tokens: readonly EditorToken[]): number[] {
  return tokens
    .filter(({ type }, index) => {
      const next = tokens[index + 1];
      return type === 'At' && !(next && /^(?:use|header)$/.test(text.slice(next.start, next.end)));
    })
    .map(({ start }) => start);
}

/**
 * Leave out the fields of which the block or the field around them is gone. An older field has to
 * be in the same block as before, so no other one may start between them.
 */
function withParents(
  names: readonly NamePlace[],
  fresh: ReadonlySet<NamePlace>,
  sections: readonly number[]
): NamePlace[] {
  /** The last section with each definition. */
  const known = new Map<number, number>();
  let section = 0;
  return names.filter((place) => {
    const { start, key, parent, isDefinition } = place;
    while (section < sections.length && sections[section]! < start) section++;
    if (!isDefinition) return true;
    if (parent !== undefined) {
      const around = known.get(parent);
      if (around === undefined || (around !== section && !fresh.has(place))) return false;
    }
    known.set(key, section);
    return true;
  });
}

/**
 * Read which places of a text lead somewhere.
 *
 * @param text - Content of the file
 * @param good - The last text without errors. While the new text is broken, the names in its
 *   unchanged parts stay known.
 */
export function readNavigation(text: string, good?: Navigation): Navigation {
  const result = parseForEditor(text);
  const complete = result.errors.length === 0;
  // A kept name needs the same key as the new ones
  const table = new KeyTable(complete ? undefined : good?.keys);
  const definitions = readDefinitions(result, table);
  const imports = readImports(result).sort(byStart);
  const { keys } = table;
  if (complete || !good) {
    const targets = readTargets(result, table, targetNames(table, definitions));
    return { text, names: [...definitions, ...targets].sort(byStart), imports, keys, complete };
  }

  const move = moverBetween(good.text, text);
  const isCode = codeIn(result.tokens);
  const sections = sectionStarts(text, result.tokens);
  const keep = (names: readonly NamePlace[]): NamePlace[] =>
    withParents(withKept(names, good.names, move, isCode), new Set(names), sections);
  // A kept alias or agent still changes how a target is read
  const known = keep(definitions).filter(({ isDefinition }) => isDefinition);
  return {
    text,
    names: keep([...definitions, ...readTargets(result, table, targetNames(table, known))]),
    imports: withKept(imports, good.imports, move, isCode),
    keys,
    complete,
  };
}

/** The place under the cursor. The cursor can also stand directly behind it. */
export function placeAt<Place extends OffsetRange>(
  places: readonly Place[],
  offset: number
): Place | undefined {
  return places.find(({ start, end }) => start <= offset && offset <= end);
}

/** Where the name under the cursor is given in this file. */
export function definitionsAt({ names }: Navigation, offset: number): NamePlace[] {
  const place = placeAt(names, offset);
  return names.filter(({ key, isDefinition }) => isDefinition && key === place?.key);
}

/** Each place of this file with the name under the cursor. */
export function referencesAt(
  { names }: Navigation,
  offset: number,
  includeDeclaration: boolean
): NamePlace[] {
  const place = placeAt(names, offset);
  return names.filter(
    ({ key, isDefinition }) => key === place?.key && (includeDeclaration || !isDefinition)
  );
}
