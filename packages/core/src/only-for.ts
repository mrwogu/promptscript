import {
  isCanonicalProgram,
  normalizeProgram,
  reconcileBlockBody,
  toLegacyProgram,
} from './canonical-ast.js';
import { ResolveError } from './errors/index.js';
import type {
  Block,
  BlockContent,
  ComposedPhase,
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
import { compareVersions, isValidVersion } from './utils/version.js';

/** The field which limits an entry to some targets. */
export const ONLY_FOR_FIELD = 'onlyFor';

/** The path of the `@use` which an `onlyFor` list comes from. */
const IMPORT_FIELD = '__onlyForFrom';

/** Set when an imported list limits an entry which another file writes without a list. */
const NARROWS_FIELD = '__onlyForNarrows';

/** The list which an entry had before an `@override` without one replaced it. */
const DROPPED_FIELD = '__onlyForDropped';

const LIST_FIELDS: ReadonlySet<string> = new Set([
  ONLY_FOR_FIELD,
  IMPORT_FIELD,
  NARROWS_FIELD,
  DROPPED_FIELD,
]);

/** The value of an entry which is no object, such as the text of a shortcut, next to its list. */
const TEXT_FIELD = '__onlyForText';

/** The first syntax version with `onlyFor`. */
const FIRST_SYNTAX = '1.8.0';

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

/**
 * Whether `onlyFor` limits entries in this program. With an older syntax version it is a field
 * like any other, so such a project does not change.
 */
export function hasTargetLists({ meta }: Pick<ProgramInput, 'meta'>): boolean {
  const syntax = meta?.fields?.['syntax'];
  if (typeof syntax !== 'string' || !isValidVersion(syntax)) return true;
  return compareVersions(syntax, FIRST_SYNTAX) >= 0;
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
  if (!hasTargetLists(program)) return [];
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

/** The list which an `@override` dropped, when no later layer wrote another one. */
export function droppedTargets(entry: Value | undefined): string[] | undefined {
  const dropped = limitedEntryFields(entry)?.[DROPPED_FIELD];
  return dropped === undefined || onlyForTargets(entry) ? undefined : textList(dropped);
}

/** Whether an entry has a list, or something of the resolver about one. */
function hasListData(entry: Value): boolean {
  return Object.keys(limitedEntryFields(entry) ?? {}).some(isTargetListField);
}

/**
 * The entry without what the resolver remembers about its list. The list itself stays.
 *
 * @internal Used to compare agents.
 */
export function withoutListNotes(entry: Value): Value {
  const fields = limitedEntryFields(entry);
  const isNote = (name: string): boolean => LIST_FIELDS.has(name) && name !== ONLY_FOR_FIELD;
  if (!fields || !Object.keys(fields).some(isNote)) return entry;
  const kept = Object.entries(fields).filter(([name]) => !isNote(name));
  return withFields(entry, Object.fromEntries(kept));
}

/** Whether a field of an entry belongs to its `onlyFor` list. */
export function isTargetListField(name: string): boolean {
  return LIST_FIELDS.has(name) || name === TEXT_FIELD;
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

/** Removes the `only-for` field from the frontmatter of a skill file. */
export type FrontmatterCleaner = (frontmatter: string) => string;

/** The entry without its list, as a text again when it was one. */
function plainEntry(entry: Value, keepsList = false): Value {
  const fields = limitedEntryFields(entry);
  if (!fields) return entry;
  const isKept = (name: string): boolean =>
    !isTargetListField(name) || (keepsList && name === ONLY_FOR_FIELD);
  const names = Object.keys(fields);
  const text = fields[TEXT_FIELD];
  if (text !== undefined && names.every(isTargetListField)) return text;
  if (names.every(isKept)) return entry;
  return withFields(
    entry,
    Object.fromEntries(Object.entries(fields).filter(([name]) => isKept(name)))
  );
}

/** The entry as its target gets it, also without the list in the frontmatter of its file. */
function entryForTarget(entry: Value, clean: FrontmatterCleaner): Value {
  const plain = plainEntry(entry);
  const fields = limitedEntryFields(plain);
  const frontmatter = fields?.['__rawFrontmatter'];
  if (typeof frontmatter !== 'string') return plain;
  return withFields(plain, { ...fields, __rawFrontmatter: clean(frontmatter) });
}

function blockForTarget(block: Block, target: string, clean: FrontmatterCleaner): Block[] {
  const entries = entriesOf(block);
  if (!entries.some(([, entry]) => hasListData(entry))) return [block];

  const leftOut = new Set(
    entries.filter(([, entry]) => !isEntryFor(entry, target)).map(([name]) => name)
  );
  const kept = entries
    .filter(([name]) => !leftOut.has(name))
    .map(([name, entry]): [string, Value] => {
      const plain = entryForTarget(entry, clean);
      return [name, block.name === 'guards' ? withoutLeftOutRequires(plain, leftOut) : plain];
    });
  const result = withEntries(block, kept);
  return isEmptyBlock(result) ? [] : [result];
}

/** The entries as a program without target lists has them, where `onlyFor` is an own field. */
function withoutListData(block: Block): Block {
  const changed = changeEntries(block, (_name, entry) => plainEntry(entry, true));
  return changed === block ? block : reconciled(changed);
}

/**
 * The program as one target gets it: without the entries which are not for it, and without the
 * `onlyFor` lists. The input is not changed. A program without a list is returned as it is.
 *
 * @param clean - Removes `only-for` from the frontmatter of a skill file. It needs a YAML parser,
 * which this package does not have. Without it the frontmatter stays as it is.
 */
export function programForTarget(
  program: ProgramInput,
  target: string,
  clean: FrontmatterCleaner = (frontmatter) => frontmatter
): ProgramInput {
  const isLimited = hasTargetLists(program);
  const legacy = isCanonicalProgram(program)
    ? toLegacyProgram(program, { preserveCanonicalBody: true })
    : program;
  const blocks = isLimited
    ? legacy.blocks.flatMap((block) => blockForTarget(block, target, clean))
    : legacy.blocks.map(withoutListData);
  const isSame =
    blocks.length === legacy.blocks.length &&
    blocks.every((block, index) => block === legacy.blocks[index]);
  if (isSame) return program;
  const result: Program = { ...legacy, blocks };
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
  const weakEntries = new Map(entriesOf(weak));
  const pairs = new Map(
    entriesOf(strong)
      .filter(([name]) => weakEntries.has(name))
      .map(([name, entry]) => [name, withOneList(entry, weakEntries.get(name)!)])
  );
  const layer = (block: Block, index: 0 | 1): Block =>
    changeEntries(block, (name, entry) => (pairs.has(name) ? pairs.get(name)![index] : entry));
  return [layer(strong, 0), layer(weak, 1)];
}

/** An imported list limits an entry which has none in the other layer. */
function narrowing(entry: Value, other: Value): Value {
  const fields = limitedEntryFields(entry);
  if (fields?.[IMPORT_FIELD] === undefined || onlyForTargets(other) !== undefined) return entry;
  return withFields(entry, { ...fields, [NARROWS_FIELD]: true });
}

function withOneList(strong: Value, weak: Value): [Value, Value] {
  const isStrongLimited = onlyForTargets(strong) !== undefined;
  const isMerged = isMergedByField(strong) && isMergedByField(weak);
  if (!isStrongLimited && onlyForTargets(weak) === undefined) {
    if (isMerged || (!hasListData(strong) && !hasListData(weak))) return [strong, weak];
    const kept = withKeptList(weak, strong);
    return [kept, kept];
  }
  const own = narrowing(strong, weak);
  const below = narrowing(weak, strong);
  if (isMerged) {
    return [own, isStrongLimited ? withoutList(weak) : below];
  }
  // One entry takes the place of the other one, so it needs the list of both layers itself
  const winner = hasOnlyList(strong) ? weak : strong;
  const entry = withListOf(winner, isStrongLimited ? own : below);
  return [entry, entry];
}

/** Whether a merge joins the fields of the entry. A text or a text with fields is replaced. */
function isMergedByField(entry: Value): boolean {
  const fields = limitedEntryFields(entry);
  return fields !== undefined && !isParserNode(entry) && !Object.hasOwn(fields, TEXT_FIELD);
}

function hasOnlyList(entry: Value): boolean {
  if (isParserNode(entry)) return false;
  const names = Object.keys(limitedEntryFields(entry) ?? {});
  return names.length > 0 && names.every((name) => LIST_FIELDS.has(name));
}

/** The entry with the list of another one. */
function withListOf(entry: Value, owner: Value): Value {
  const list = Object.entries(limitedEntryFields(owner) ?? {}).filter(([name]) =>
    LIST_FIELDS.has(name)
  );
  const plain = withoutList(entry);
  const fields = limitedEntryFields(plain) ?? { [TEXT_FIELD]: entry };
  return withFields(plain, { ...fields, ...Object.fromEntries(list) });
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

/** Whether an `@extend` writes nothing but the list of this entry. */
function writesOnlyList(path: readonly string[], name: string, { content }: ExtendBlock): boolean {
  if (path.length > 1) return true;
  if (!hasEntries(content)) return false;
  return hasOnlyList(path.length === 1 ? content.properties : (content.properties[name] ?? null));
}

/**
 * The block without the lists which an `@extend` writes again, so that the new list replaces the
 * old one. An entry which is a text is one again, until `withKeptTargetLists` gives it its list.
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
  // Dash entries only go to a list which is there. A skill has own rules for its lists.
  const hasItems =
    path.length === 2 &&
    block.name !== 'skills' &&
    ext.canonicalBody?.entries.some((entry) => entry.type === 'ListEntry') === true;
  return changeEntries(block, (name, entry) => {
    const fields = limitedEntryFields(entry);
    const text = fields && Object.hasOwn(fields, TEXT_FIELD) ? plainEntry(entry) : entry;
    if (!names.has(name)) return text;
    if (!limitedEntryFields(text)) {
      if (!writesOnlyList(path, name, ext)) return text;
      return { [TEXT_FIELD]: text, ...(hasItems && { [ONLY_FOR_FIELD]: [] }) };
    }
    const open = withoutList(text);
    return hasItems
      ? withFields(open, { ...limitedEntryFields(open), [ONLY_FOR_FIELD]: [] })
      : open;
  });
}

/**
 * The block after an `@extend`, where an entry which the statement replaced keeps its list.
 *
 * @internal Shared by the resolvers.
 */
export function withKeptTargetLists(before: Block, after: Block): Block {
  const old = new Map(entriesOf(before));
  const kept = changeEntries(after, (name, entry) => withKeptList(old.get(name) ?? null, entry));
  return kept === after ? after : reconciled(kept);
}

/** The new entry with what the old one has about its list, when it has nothing itself. */
function withKeptList(before: Value, after: Value): Value {
  if (onlyForTargets(after) !== undefined) return after;
  const isLost = onlyForTargets(before) !== undefined;
  const isForgotten = droppedTargets(before) !== undefined && droppedTargets(after) === undefined;
  return isLost || isForgotten ? withListOf(after, before) : after;
}

/**
 * The block after an `@override`, which replaces entries together with their lists. An entry
 * which lost its list this way keeps it as a note, so that the validator can warn.
 *
 * @internal Used by the block override.
 */
export function withDroppedTargetLists(before: Block, after: Block): Block {
  const old = new Map(entriesOf(before));
  const noted = changeEntries(after, (name, entry) => {
    const owner = old.get(name);
    const dropped = onlyForTargets(owner) ?? droppedTargets(owner);
    if (!dropped || onlyForTargets(entry) !== undefined) return entry;
    return withListOf(entry, { [DROPPED_FIELD]: dropped });
  });
  return noted === after ? after : reconciled(noted);
}

function composedPhases(skill: Value): ComposedPhase[] {
  const phases = limitedEntryFields(skill)?.['__composedFrom'];
  return Array.isArray(phases) ? (phases as unknown as ComposedPhase[]) : [];
}

/**
 * The phases of a skill whose lists need a check, when the skill is a phase itself.
 *
 * @internal Shared by the resolvers.
 */
export function limitedPhases(skill: Readonly<Record<string, Value>>): ComposedPhase[] {
  return composedPhases(skill as Record<string, Value>)
    .filter(({ onlyFor, phases }) => onlyFor || phases)
    .map(({ name, source, loc, onlyFor, hasTargetLists: isActive, phases }) => ({
      name,
      source,
      composedBlocks: [],
      ...(loc && { loc }),
      ...(onlyFor && { onlyFor, hasTargetLists: isActive }),
      ...(phases && { phases }),
    }));
}

/**
 * An error for each phase whose list is not the one of the skill which it went into. The skill is
 * one file, so a target gets all of its phases or none. An `@extend` can still change the list
 * after the composition, and only the compiled file says whether lists count. So this needs the
 * compiled file, after its last statement. With an older syntax there, only a phase counts which
 * has the feature itself, or gets it from the file which uses it.
 *
 * @internal Shared by the resolvers.
 */
export function findPhaseTargetErrors(program: Program): ResolveError[] {
  const isActive = hasTargetLists(program);
  return program.blocks
    .filter(({ name }) => name === 'skills')
    .flatMap(entriesOf)
    .flatMap(([name, skill]) =>
      phaseTargetErrors(name, onlyForTargets(skill), composedPhases(skill), isActive)
    );
}

function phaseTargetErrors(
  skillName: string,
  own: readonly string[] | undefined,
  phases: readonly ComposedPhase[],
  isActive: boolean
): ResolveError[] {
  const named = (targets: readonly string[]): string =>
    targets.map((name) => `"${name}"`).join(', ');
  return phases.flatMap((phase) => {
    const { name, loc, onlyFor } = phase;
    const inner = phaseTargetErrors(name, onlyFor, phase.phases ?? [], isActive);
    if (!onlyFor || !(isActive || phase.hasTargetLists)) return inner;
    const isSame =
      own !== undefined &&
      own.every((target) => onlyFor.includes(target)) &&
      onlyFor.every((target) => own.includes(target));
    if (isSame) return inner;
    return [
      ...inner,
      new ResolveError(
        `The phase "${name}" is only for ${named(onlyFor)}, but the skill "${skillName}" which uses it ` +
          `is for ${own ? named(own) : 'every target'}. Give both the same ${ONLY_FOR_FIELD} list, ` +
          `or remove it from the phase.`,
        loc
      ),
    ];
  });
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
