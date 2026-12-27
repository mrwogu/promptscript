import {
  isCanonicalProgram,
  normalizeProgram,
  reconcileBlockBody,
  toLegacyProgram,
} from './canonical-ast.js';
import type {
  Block,
  BlockContent,
  ExtendBlock,
  MixedContent,
  ObjectContent,
  Program,
  ProgramInput,
  SourceLocation,
  Value,
} from './types/index.js';
import { isNodeOfType, isParserNode } from './utils/content-nodes.js';
import { textField, textList } from './utils/text-field.js';

/** The field which limits an entry to some targets. */
export const ONLY_FOR_FIELD = 'onlyFor';

/** The path of the `@use` which an `onlyFor` list comes from. */
const IMPORT_FIELD = '__onlyForFrom';

/** Set when an imported list limits an entry which another file writes without a list. */
const NARROWS_FIELD = '__onlyForNarrows';

const LIST_FIELDS: ReadonlySet<string> = new Set([ONLY_FOR_FIELD, IMPORT_FIELD, NARROWS_FIELD]);

const ONLY_FOR_BLOCKS: ReadonlySet<string> = new Set([
  'guards',
  'skills',
  'agents',
  'shortcuts',
  'commands',
  'mcpServers',
  'hooks',
]);

/** An entry with an `onlyFor` list. */
export interface LimitedEntry {
  /** Block name without the `@` */
  block: string;
  /** Name of the entry in the block */
  name: string;
  /** The targets which get the entry */
  targets: string[];
  /** Location of the block */
  location: SourceLocation;
}

/** Whether entries of this block can have an `onlyFor` list. */
export function canLimitEntries(blockName: string): boolean {
  return ONLY_FOR_BLOCKS.has(blockName);
}

/** The fields of an entry, also of one with a text next to them. */
export function limitedEntryFields(
  entry: Value | undefined
): Readonly<Record<string, Value>> | undefined {
  if (isNodeOfType(entry, 'MixedContent')) return entry.properties;
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return undefined;
  return isParserNode(entry) ? undefined : (entry as Record<string, Value>);
}

function withFields(entry: Value, fields: Record<string, Value>): Value {
  if (!isNodeOfType(entry, 'MixedContent')) return fields;
  return { ...(entry as MixedContent), properties: fields } as unknown as Value;
}

/** The targets in an `onlyFor` list. Undefined means every target. */
export function onlyForTargets(entry: Value | undefined): string[] | undefined {
  const written = ownField(limitedEntryFields(entry), ONLY_FOR_FIELD);
  if (written === undefined) return undefined;
  const single = textField(written);
  return single === undefined ? textList(written) : [single];
}

function ownField(
  fields: Readonly<Record<string, Value>> | undefined,
  name: string
): Value | undefined {
  return fields && Object.hasOwn(fields, name) ? fields[name] : undefined;
}

function hasEntries(content: BlockContent): content is ObjectContent | MixedContent {
  return content.type === 'ObjectContent' || content.type === 'MixedContent';
}

function entriesOf(block: Block): [string, Value][] {
  if (!canLimitEntries(block.name) || !hasEntries(block.content)) return [];
  return Object.entries(block.content.properties);
}

/** The entries of a program which are not for every target. */
export function limitedEntries(program: ProgramInput): LimitedEntry[] {
  const { blocks } = isCanonicalProgram(program) ? toLegacyProgram(program) : program;
  return blocks.flatMap((block) =>
    entriesOf(block).flatMap(([name, entry]) => {
      const targets = onlyForTargets(entry);
      return targets ? [{ block: block.name, name, targets, location: block.loc }] : [];
    })
  );
}

/** The path of the `@use` whose list limits an entry which has no list of its own. */
export function narrowingImport(entry: Value | undefined): string | undefined {
  const fields = limitedEntryFields(entry);
  const path = fields?.[IMPORT_FIELD];
  return fields?.[NARROWS_FIELD] === true && typeof path === 'string' ? path : undefined;
}

/** Whether a field of an entry belongs to its `onlyFor` list. */
export function isTargetListField(name: string): boolean {
  return LIST_FIELDS.has(name);
}

/** Whether the target gets the entry. */
export function isEntryFor(entry: Value | undefined, target: string): boolean {
  return onlyForTargets(entry)?.includes(target) ?? true;
}

function withoutList(entry: Value): Value {
  const fields = limitedEntryFields(entry);
  if (!fields || !Object.hasOwn(fields, ONLY_FOR_FIELD)) return entry;
  const kept = Object.entries(fields).filter(([name]) => !LIST_FIELDS.has(name));
  return withFields(entry, Object.fromEntries(kept));
}

function withEntries(block: Block, entries: [string, Value][]): Block {
  const content = {
    ...(block.content as ObjectContent | MixedContent),
    properties: Object.fromEntries(entries),
  };
  return reconciled({ ...block, content });
}

function reconciled(block: Block): Block {
  if (!block.canonicalBody) return block;
  return { ...block, canonicalBody: reconcileBlockBody(block.canonicalBody, block.content) };
}

/** A guard without the texts of the guards in `requires` which the target does not get. */
function withoutLeftOutRequires(guard: Value, leftOut: ReadonlySet<string>): Value {
  const fields = limitedEntryFields(guard);
  const resolved = fields?.['__resolvedRequires'];
  if (!fields || !Array.isArray(resolved)) return guard;
  const kept = resolved.filter((item) => {
    const name = limitedEntryFields(item)?.['name'];
    return typeof name !== 'string' || !leftOut.has(name);
  });
  return withFields(guard, { ...fields, __resolvedRequires: kept });
}

function isEmptyBlock({ content }: Block): boolean {
  if (!hasEntries(content) || Object.keys(content.properties).length > 0) return false;
  const text = content.type === 'MixedContent' ? content.text : undefined;
  return !text && !content.listItems?.length && !content.inlineUses?.length;
}

/** The name of the list in the frontmatter of a skill, agent or command file. */
export const ONLY_FOR_FRONTMATTER_KEY = 'only-for';

/** Frontmatter without its `only-for` field, which no target knows. */
function withoutListLines(frontmatter: string): string {
  let isInList = false;
  return frontmatter
    .split('\n')
    .filter((line) => {
      if (/^["']?only-for["']?\s*:/.test(line)) isInList = true;
      // The items of a list and a comment between them can start in the first column
      else if (/^[^\s\-\]#]/.test(line)) isInList = false;
      return !isInList;
    })
    .join('\n');
}

/** The entry as its target gets it, also without the list in the frontmatter of its file. */
function plainEntry(entry: Value): Value {
  const plain = withoutList(entry);
  const fields = limitedEntryFields(plain);
  const frontmatter = fields?.['__rawFrontmatter'];
  if (typeof frontmatter !== 'string') return plain;
  return withFields(plain, { ...fields, __rawFrontmatter: withoutListLines(frontmatter) });
}

function blockForTarget(block: Block, target: string): Block[] {
  const entries = entriesOf(block);
  const isLimited = entries.some(([, entry]) => onlyForTargets(entry) !== undefined);
  if (!isLimited) return [block];

  const leftOut = new Set(
    entries.filter(([, entry]) => !isEntryFor(entry, target)).map(([name]) => name)
  );
  const kept = entries
    .filter(([name]) => !leftOut.has(name))
    .map(([name, entry]): [string, Value] => {
      const plain = plainEntry(entry);
      return [name, block.name === 'guards' ? withoutLeftOutRequires(plain, leftOut) : plain];
    });
  const result = withEntries(block, kept);
  return isEmptyBlock(result) ? [] : [result];
}

/**
 * The program as one target gets it: without the entries which are not for it, and without the
 * `onlyFor` lists. The input is not changed. A program without a list is returned as it is.
 */
export function programForTarget(program: ProgramInput, target: string): ProgramInput {
  if (limitedEntries(program).length === 0) return program;
  const legacy = isCanonicalProgram(program)
    ? toLegacyProgram(program, { preserveCanonicalBody: true })
    : program;
  const result: Program = {
    ...legacy,
    blocks: legacy.blocks.flatMap((block) => blockForTarget(block, target)),
  };
  return isCanonicalProgram(program) ? normalizeProgram(result) : result;
}

/**
 * The program with another `onlyFor` list for one entry. An empty list gives it to no target.
 *
 * @internal Used by the formatters to compare outputs with and without the entry.
 */
export function withTargetList(
  program: ProgramInput,
  { block: blockName, name: entryName }: Pick<LimitedEntry, 'block' | 'name'>,
  targets: readonly string[]
): Program {
  const legacy = isCanonicalProgram(program)
    ? toLegacyProgram(program, { preserveCanonicalBody: true })
    : program;
  const change = (name: string, entry: Value): Value =>
    name === entryName
      ? withFields(entry, { ...limitedEntryFields(entry), [ONLY_FOR_FIELD]: [...targets] })
      : entry;
  return {
    ...legacy,
    blocks: legacy.blocks.map((block) =>
      block.name === blockName ? reconciled(changeEntries(block, change)) : block
    ),
  };
}

/**
 * Imported blocks whose `onlyFor` lists name the import, to say later where a list comes from.
 *
 * @internal Used by the import of a file.
 */
export function withImportedLists(blocks: readonly Block[], importPath: string): Block[] {
  return blocks.map((block) =>
    changeEntries(block, (_name, entry) => {
      const fields = limitedEntryFields(entry);
      if (!fields || onlyForTargets(entry) === undefined || fields[NARROWS_FIELD]) return entry;
      return withFields(entry, { ...fields, [IMPORT_FIELD]: importPath });
    })
  );
}

/**
 * Leave one list for each entry which two layers have. Lists are joined in a merge, and a joined
 * `onlyFor` would give the entry to more targets than each layer asks for.
 *
 * @param strong - The layer whose values win
 * @returns The strong and the weak layer, ready to merge
 * @internal Used by the block merge.
 */
export function withOneTargetList(strong: Block, weak: Block): [Block, Block] {
  const strongEntries = new Map(entriesOf(strong));
  const weakEntries = new Map(entriesOf(weak));
  /** An imported list limits an entry which has none in the other layer. */
  const narrowing = (entry: Value, other: Value | undefined): Value => {
    const fields = limitedEntryFields(entry);
    const isNarrowing =
      fields?.[IMPORT_FIELD] !== undefined &&
      limitedEntryFields(other) !== undefined &&
      onlyForTargets(other) === undefined;
    return isNarrowing ? withFields(entry, { ...fields, [NARROWS_FIELD]: true }) : entry;
  };
  return [
    changeEntries(strong, (name, entry) => narrowing(entry, weakEntries.get(name))),
    changeEntries(weak, (name, entry) => {
      const other = strongEntries.get(name);
      return onlyForTargets(other) === undefined ? narrowing(entry, other) : withoutList(entry);
    }),
  ];
}

function changeEntries(block: Block, change: (name: string, entry: Value) => Value): Block {
  const entries = entriesOf(block);
  const changed = entries.map(([name, entry]): [string, Value] => [name, change(name, entry)]);
  if (changed.every(([, entry], index) => entry === entries[index]![1])) return block;
  return {
    ...block,
    content: {
      ...(block.content as ObjectContent | MixedContent),
      properties: Object.fromEntries(changed),
    },
  };
}

/** The entries whose `onlyFor` list an `@extend` writes. */
function entriesWithNewList(path: readonly string[], ext: ExtendBlock): string[] {
  const [name, field] = path;
  if (field !== undefined) return field === ONLY_FOR_FIELD ? [name!] : [];
  if (!hasEntries(ext.content)) return [];
  const { properties } = ext.content;
  if (name !== undefined) return Object.hasOwn(properties, ONLY_FOR_FIELD) ? [name] : [];
  return Object.entries(properties)
    .filter(([, entry]) => onlyForTargets(entry) !== undefined)
    .map(([entryName]) => entryName);
}

/**
 * The block without the lists which an `@extend` writes again, so that the new list replaces the
 * old one.
 *
 * @param path - The path of the `@extend` below the block
 * @internal Shared by the resolvers.
 */
export function withoutReplacedTargetLists(
  block: Block,
  path: readonly string[],
  ext: ExtendBlock
): Block {
  if (!canLimitEntries(block.name)) return block;
  const names = new Set(entriesWithNewList(path, ext));
  if (names.size === 0) return block;
  return changeEntries(block, (name, entry) => (names.has(name) ? withoutList(entry) : entry));
}

/** Where a program writes an `onlyFor` list, in a block or in an `@extend`. */
export function targetListLocations(program: Program): SourceLocation[] {
  const blocks = program.blocks
    .filter((block) => entriesOf(block).some(([, entry]) => onlyForTargets(entry) !== undefined))
    .map((block) => block.loc);
  const extensions = program.extends
    .filter((ext) => {
      const path = ext.targetPath.split('.');
      const index = path.findIndex(canLimitEntries);
      return index !== -1 && entriesWithNewList(path.slice(index + 1), ext).length > 0;
    })
    .map((ext) => ext.loc);
  return [...blocks, ...extensions];
}
