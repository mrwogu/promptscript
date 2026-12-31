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
  type OffsetRange,
} from '@promptscript/parser';

/** A name in the text: where it is written, and what it stands for. */
export interface NamePlace extends OffsetRange {
  /** The same for each place of one block, field or alias. */
  readonly key: string;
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
  /** False when the text has errors, so blocks can be missing. */
  readonly complete: boolean;
}

type Field = DeepReadonly<FieldEntry | ObjectFieldNode>;
type Entries = DeepReadonly<readonly BlockEntry[]>;

const byStart = (left: OffsetRange, right: OffsetRange): number => left.start - right.start;
const blockKey = (path: readonly string[]): string => JSON.stringify(path);
const aliasKey = (path: readonly string[]): string => `alias ${JSON.stringify(path)}`;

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

function readImports({ ast, ranges }: EditorParseResult): ImportPlace[] {
  const inline = bodiesOf(ast)
    .flat()
    .flatMap((entry) => (entry.type === 'InlineUseEntry' ? [entry.declaration] : []));
  return [...(ast.inherit ? [ast.inherit] : []), ...ast.uses, ...inline].flatMap(
    ({ loc, path }) => {
      const range = ranges.get(loc.offset!)?.path;
      return range ? [{ ...range, path }] : [];
    }
  );
}

/** The names which this file gives: aliases, blocks and their fields. */
function readDefinitions({ ast, ranges }: EditorParseResult): NamePlace[] {
  const places: NamePlace[] = [];
  const add = (range: OffsetRange | undefined, key: string): void => {
    if (range) places.push({ ...range, key, isDefinition: true });
  };
  const addFields = (fields: readonly Field[], parent: readonly string[]): void => {
    for (const { name, value, loc } of fields) {
      const path = [...parent, name];
      add(ranges.get(loc.offset!)?.name, blockKey(path));
      if (value.type === 'ObjectValueNode') addFields(value.fields, path);
    }
  };

  for (const { alias, loc } of ast.uses) {
    if (alias !== undefined) add(ranges.get(loc.offset!)?.alias, aliasKey([alias]));
  }
  for (const { name, body, loc } of ast.blocks) {
    const path = [getCanonicalBlockName(name)];
    add(ranges.get(loc.offset!)?.name, blockKey(path));
    addFields(fieldsOf(body.entries), path);
  }
  return places;
}

/** The names of `@extend` and `@override` targets, read as the resolver reads them. */
function readTargets({ ast, tokens, ranges }: EditorParseResult): NamePlace[] {
  const aliases = new Set(ast.uses.map(({ alias }) => alias));
  const agents = Object.fromEntries(
    ast.blocks
      .filter(({ name }) => name === 'agents')
      .flatMap(({ body }) => fieldsOf(body.entries).map(({ name }) => [name, true]))
  );

  const tokenAt = new Map(tokens.map(({ start }, at) => [start, at]));

  const placesOf = (names: readonly EditorToken[], parts: readonly string[]): NamePlace[] => {
    const root = parts[0]!;
    // One name alone is a block, also when an alias has the same name
    if (parts.length > 1 && aliases.has(root)) {
      return names.map(({ start, end }, at) => ({
        start,
        end,
        key: aliasKey(parts.slice(0, at + 1)),
        isDefinition: false,
      }));
    }
    const agentsAt = root === 'agents' ? 0 : -1;
    // The name of an agent can have dots, and "agents." before it can be left out
    const agentPath = resolveAgentTargetPath(parts, agentsAt, '', agents);
    const path = agentPath
      ? ['agents', ...agentPath]
      : [getCanonicalBlockName(root), ...parts.slice(1)];
    const places: NamePlace[] = [];
    let at = 0;
    for (let depth = agentPath && agentsAt < 0 ? 2 : 1; depth <= path.length; depth++) {
      const width = path[depth - 1]!.split('.').length;
      const { start } = names[at]!;
      at += width;
      const { end } = names[at - 1]!;
      places.push({ start, end, key: blockKey(path.slice(0, depth)), isDefinition: false });
    }
    return places;
  };

  return [...ast.extends, ...(ast.overrides ?? [])].flatMap(({ targetPath, loc }) => {
    const target = ranges.get(loc.offset!)?.name;
    const parts = targetPath.split('.');
    const names: EditorToken[] = [];
    for (let at = tokenAt.get(target?.start ?? -1) ?? tokens.length; at < tokens.length; at++) {
      const token = tokens[at]!;
      if (token.end > target!.end) break;
      if (token.type !== 'Dot') names.push(token);
    }
    return names.length === parts.length ? placesOf(names, parts) : [];
  });
}

/** Move a place of an older text into the new one. Nothing when the text there has changed. */
function moverBetween(before: string, after: string): (range: OffsetRange) => number | undefined {
  const shortest = Math.min(before.length, after.length);
  let same = 0;
  while (same < shortest && before[same] === after[same]) same++;
  let sameEnd = 0;
  while (
    sameEnd < shortest - same &&
    before[before.length - 1 - sameEnd] === after[after.length - 1 - sameEnd]
  ) {
    sameEnd++;
  }
  return ({ start, end }) => {
    // A name which touches the change can be another one now
    if (end < same) return 0;
    return start > before.length - sameEnd ? after.length - before.length : undefined;
  };
}

/** The new places, and the older ones in the parts which did not change. */
function withKept<Place extends OffsetRange>(
  places: readonly Place[],
  older: readonly Place[],
  move: (range: OffsetRange) => number | undefined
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
    if (isNew) kept.push({ ...place, start, end });
  }
  return [...sorted, ...kept].sort(byStart);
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
  const names = [...readDefinitions(result), ...readTargets(result)].sort(byStart);
  const imports = readImports(result).sort(byStart);
  const complete = result.errors.length === 0;
  if (complete || !good) return { text, names, imports, complete };

  const move = moverBetween(good.text, text);
  return {
    text,
    names: withKept(names, good.names, move),
    imports: withKept(imports, good.imports, move),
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
