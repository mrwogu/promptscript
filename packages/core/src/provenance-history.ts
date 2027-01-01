import type {
  Block,
  CanonicalBlock,
  ProgramInput,
  ProgramOperation,
  ProvenanceEntry,
  ProvenanceEvent,
  ProvenanceLink,
  ProvenanceOperation,
  ProvenanceStep,
  ProvenanceTrace,
  SourceLocation,
  ValueNode,
} from './types/index.js';
import {
  bodyOf,
  compareProvenance,
  movedPath,
  PlacedValues,
  placesOf,
  singleFieldsOf,
} from './provenance-changes.js';
import type { MisplacedItem, ProvenanceChanges } from './provenance-changes.js';
import {
  cloneLocation,
  collectEntries,
  declarationStep,
  eventStep,
  pathSort,
  sourceKey,
  uniqueByIdentity,
  valueNodeToValue,
} from './provenance-nodes.js';
import type { MutableProvenanceEntry } from './provenance-nodes.js';
import { collectProvenance, prefixProvenance } from './provenance.js';
import { qualifyAgentName } from './agent-names.js';

/**
 * The blocks before and after a statement.
 *
 * @internal Shared by the resolvers.
 */
export interface ChangedBlocks {
  readonly before: readonly Block[];
  readonly after: readonly Block[];
}

/**
 * The traces of a resolved file.
 *
 * @internal Shared by the resolvers.
 */
export interface CollectedProvenance {
  readonly provenance: ProvenanceTrace;
  /**
   * The files which contributed to each value, as 2.0 recorded them. A prompt bundle names
   * these files, and a bundle which was made before must not change. So nothing may correct it.
   */
  readonly contributions: ProvenanceTrace;
}

/** An entry of an imported file, with the place which the AST has for the value. */
interface ImportedEntry {
  readonly entry: ProvenanceEntry;
  readonly place: SourceLocation;
}

/** A value whose place in the AST is not the one where it is written. */
interface CorrectedPlace {
  readonly inAst: SourceLocation;
  readonly written: SourceLocation;
}

/** The parts of a block which tell what a statement writes. */
type WrittenBlock = Pick<CanonicalBlock, 'name' | 'body' | 'loc'>;

/** What changed the blocks, for the steps which the history adds. */
interface ChangingStatement {
  readonly operation: Exclude<ProvenanceOperation, 'compose' | 'generated'>;
  /** Where it is written. Without it, the place of the value which is there now */
  readonly source?: SourceLocation;
  /** What it writes, by its value */
  readonly written: ReadonlyMap<string, SourceLocation>;
  /** The block which it writes */
  readonly block?: WrittenBlock;
}

const OPERATION_NAMES = {
  InheritOperation: 'inherit',
  UseOperation: 'use',
  ExtendOperation: 'extend',
  OverrideOperation: 'override',
} as const satisfies Partial<Record<ProgramOperation['type'], ProvenanceOperation>>;

/** The places of the list items below the nodes, by their values. */
function itemPlaces(
  nodes: readonly ValueNode[],
  places = new Map<string, SourceLocation>()
): Map<string, SourceLocation> {
  for (const node of nodes) {
    if (node.type === 'ArrayValueNode') {
      for (const { value, loc } of node.elements) {
        places.set(JSON.stringify(valueNodeToValue(value)), loc);
      }
      itemPlaces(
        node.elements.map(({ value }) => value),
        places
      );
    } else if (node.type === 'ObjectValueNode') {
      itemPlaces(
        node.fields.map(({ value }) => value),
        places
      );
    }
  }
  return places;
}

/**
 * A statement for the history. What a block takes away is told at the new value, as the block
 * itself can be far above it.
 */
function changingStatement(statement: ProgramOperation): ChangingStatement {
  if (statement.type === 'BlockOperation') {
    const block = statement.block as WrittenBlock;
    return { operation: 'declaration', block, written: new Map() };
  }
  const { type, loc: source } = statement;
  const entries = type === 'ExtendOperation' ? statement.extension.body.entries : [];
  const values = entries.flatMap((entry) => ('value' in entry ? [entry.value as ValueNode] : []));
  return { operation: OPERATION_NAMES[type], source, written: itemPlaces(values) };
}

/** Whether the event only tells where a block of the file writes the value. */
function isDeclared(event: ProvenanceEvent): boolean {
  return event.operation === 'declaration' && event.action === 'selected';
}

/**
 * The path which a value of an imported file has in the file with the `@use`. An alias is put
 * before the names of the agents. Other blocks keep their names.
 */
function pathUnderAlias(path: string, alias: string | undefined): string {
  // The texts, the inline imports and the header of the block are no agents
  const agent = alias && /^agents\.(?!(?:text|@use)\[|\$header$)(.*)$/.exec(path)?.[1];
  return agent ? `agents.${qualifyAgentName(alias, agent)}` : path;
}

/** A step which took a value away names its path, so it gets the alias too. */
function stepUnderAlias(step: ProvenanceStep, alias: string | undefined): ProvenanceStep {
  if (!step.removed) return step;
  const path = pathUnderAlias(step.removed.path, alias);
  // Other files share the step, so it is copied
  return path === step.removed.path ? step : { ...step, removed: { ...step.removed, path } };
}

/** The imported blocks with the names which their agents have under the alias. */
function blocksUnderAlias(blocks: readonly Block[], alias: string | undefined): readonly Block[] {
  if (!alias) return blocks;
  return blocks.map((block) => {
    if (block.name !== 'agents') return block;
    const body = bodyOf(block);
    const entries = body.entries.map((entry) =>
      entry.type === 'FieldEntry' ? { ...entry, name: qualifyAgentName(alias, entry.name) } : entry
    );
    return { ...block, canonicalBody: { ...body, entries } };
  });
}

/** The path and the ones above it, the longest one first. */
function pathsUpFrom(path: string): string[] {
  const ends = [...path.matchAll(/[.[]/g)].map(({ index }) => path.slice(0, index));
  return [path, ...ends.reverse()];
}

/** The event of the statement for the value, or for the next value above it which has one. */
function nearestEvent(
  events: ReadonlyMap<string, ProvenanceEvent>,
  path: string
): ProvenanceEvent | undefined {
  return pathsUpFrom(path)
    .map((parent) => events.get(parent))
    .find((event) => event !== undefined);
}

/** Finds the path which a value had before the statement. */
function pathsBefore({ moved }: ProvenanceChanges): (path: string) => string {
  const before = new Map(
    [...moved].flatMap(([from, to]): [string, string][] => (to === undefined ? [] : [[to, from]]))
  );
  return (path) => movedPath(path, before) ?? path;
}

const isAt = (left: SourceLocation, right: SourceLocation): boolean =>
  sourceKey(left) === sourceKey(right);

const hasSameBlocks = (left: readonly Block[], right: readonly Block[]): boolean =>
  left.length === right.length && left.every((block, index) => block === right[index]);

/** A list by the path or another key of its items. */
function groupByPath<T>(items: readonly T[], pathOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const group = groups.get(pathOf(item));
    if (group) group.push(item);
    else groups.set(pathOf(item), [item]);
  }
  return groups;
}

/**
 * The steps in the order of the statements which made them. An imported step belongs to its
 * import. A step which names no place in the file stays behind the one before it.
 */
function inStatementOrder(steps: readonly ProvenanceStep[], file: string): ProvenanceStep[] {
  let place: Pick<SourceLocation, 'line' | 'column'> = { line: 0, column: 0 };
  return steps
    .map((step) => {
      const source = step.chain[0]?.source ?? step.source;
      if (source.file === file) place = source;
      return { step, line: place.line, column: place.column };
    })
    .sort((left, right) => left.line - right.line || left.column - right.column)
    .map(({ step }) => step);
}

/**
 * The history of the values of a file while its statements are applied.
 *
 * It keeps two records. The first one is only added to, as 2.0 did, and gives the
 * contributions. The second one follows each value to its new path, and gives the history.
 * The AST can have a place which is not the one of the value. The validator and the bundles
 * use it, so the history has its own correction and does not change the AST.
 *
 * @internal Shared by the resolvers.
 */
export class ProvenanceHistory {
  private readonly recordedEntries: ProvenanceEntry[] = [];
  /** How many of the recorded events the history has */
  private followed = 0;
  private entries: ImportedEntry[] = [];
  private events: ProvenanceEvent[] = [];
  private corrected = new Map<string, CorrectedPlace>();
  /** The corrected places before the last import was merged, until its statement is followed */
  private correctedBefore?: ReadonlyMap<string, CorrectedPlace>;
  /** Index of the first entry of the last import */
  private firstImported = 0;
  /** The alias of the last import */
  private alias?: string;
  /** Where the values of the last import are written, by their path in this file */
  private importedSources: ReadonlyMap<string, SourceLocation> = new Map();
  private compared?: { readonly blocks: ChangedBlocks; readonly changes: ProvenanceChanges };

  /**
   * @param recordedEvents - The list to which the resolver adds the events of the statements
   */
  constructor(private readonly recordedEvents: readonly ProvenanceEvent[]) {}

  /** Add the entries of an imported file. */
  addImport(
    imported: { provenance: ProvenanceTrace; contributions?: ProvenanceTrace },
    link: ProvenanceLink
  ): void {
    const contributions = imported.contributions ?? imported.provenance;
    const places = new Map(contributions.entries.map(({ path, source }) => [path, source]));
    this.recordedEntries.push(...prefixProvenance(contributions, link).entries);
    this.firstImported = this.entries.length;
    this.alias = link.alias;
    this.importedSources = new Map(
      imported.provenance.entries.map(({ path, source }) => [
        pathUnderAlias(path, link.alias),
        source,
      ])
    );
    for (const entry of prefixProvenance(imported.provenance, link).entries) {
      const path = pathUnderAlias(entry.path, link.alias);
      const history = entry.history.map((step) => stepUnderAlias(step, link.alias));
      this.entries.push({ entry: { ...entry, path, history }, place: places.get(entry.path)! });
    }
  }

  /**
   * Follow the imported values to their paths after the last import was merged.
   *
   * @param imported - The imported blocks. Values which the import left out have no path in them
   * @param replaces - Whether a value of the import replaces the one which a block had
   */
  mergeImport(
    imported: readonly Block[],
    { before, after }: ChangedBlocks,
    replaces: (block: string) => boolean
  ): void {
    const named = blocksUnderAlias(imported, this.alias);
    const kept = new Set(named.map(({ name }) => name));
    const skills = named.filter(({ name }) => name === 'skills');
    for (const block of skills) {
      for (const path of placesOf('skills', bodyOf(block)).keys()) kept.add(path);
    }
    const isKept = ({ entry: { path } }: ImportedEntry): boolean => {
      const [root, name] = path.split(/[.[]/);
      if (root === 'skills' && name && path.startsWith('skills.'))
        return kept.has(`skills.${name}`);
      return kept.has(root!);
    };
    const changes = this.compare({ before, after });
    const importedChanges = compareProvenance(named, after);
    const arrived = this.followEntries(
      this.entries.slice(this.firstImported).filter(isKept),
      importedChanges
    );
    this.entries = [
      ...this.followEntries(this.entries.slice(0, this.firstImported), changes),
      ...arrived,
    ];
    this.correctedBefore = this.corrected;
    this.corrected = this.mergeCorrections(arrived, changes, importedChanges, {
      before: new PlacedValues(before),
      imported: new PlacedValues(named),
      after: new PlacedValues(after),
    });
    const names = new Set(
      before.map(({ name }) => name).filter((name) => kept.has(name) && replaces(name))
    );
    this.correctReplaced(
      arrived,
      after.filter(({ name }) => names.has(name))
    );
  }

  /**
   * The AST keeps the local place of a value which the import has too, as a finding has to name
   * the local file. But the value of the import is the one which is used.
   */
  private correctReplaced(arrived: readonly ImportedEntry[], after: readonly Block[]): void {
    if (after.length === 0) return;
    const fields = new Set(after.flatMap((block) => [...singleFieldsOf(block)]));
    const values = new PlacedValues(after);
    for (const { entry } of arrived) {
      const inAst = fields.has(entry.path) && values.placeOf(entry.path);
      if (inAst) this.corrected.set(entry.path, { inAst, written: entry.source });
    }
  }

  /**
   * The corrected places after an import. The place of a value comes in together with it, and
   * goes when the value of the other side is the one which is left.
   */
  private mergeCorrections(
    arrived: readonly ImportedEntry[],
    changes: ProvenanceChanges,
    importedChanges: ProvenanceChanges,
    values: Record<'before' | 'imported' | 'after', PlacedValues>
  ): Map<string, CorrectedPlace> {
    const kept = this.followCorrections(changes);
    const misplaced = arrived.filter(({ entry, place }) => !isAt(entry.source, place));
    if (kept.size === 0 && misplaced.length === 0) return kept;
    const [oldPath, importedPath] = [pathsBefore(changes), pathsBefore(importedChanges)];
    const isImported = (path: string): boolean => {
      const text = values.after.textOf(path);
      return (
        values.imported.textOf(importedPath(path)) === text &&
        values.before.textOf(oldPath(path)) !== text
      );
    };
    const corrected = new Map([...kept].filter(([path]) => !isImported(path)));
    for (const { entry, place } of misplaced) {
      const { path, source } = entry;
      const inAst = values.after.placeOf(path);
      if (!inAst || !isAt(inAst, place)) continue;
      const isNew = values.before.placeOf(oldPath(path)) === undefined;
      if (isNew || isImported(path)) corrected.set(path, { inAst, written: source });
    }
    return corrected;
  }

  /** Follow the values after a statement of a file whose statements are applied in their order. */
  follow(blocks: ChangedBlocks, statement: ProgramOperation): void {
    this.followStatement(blocks, changingStatement(statement));
  }

  /** Follow the values after an `@extend` up to syntax 1.5.x. */
  followExtension(
    blocks: ChangedBlocks,
    source: SourceLocation,
    body?: Block['canonicalBody']
  ): void {
    const entries = body?.entries ?? [];
    const values = entries.flatMap((entry) => ('value' in entry ? [entry.value] : []));
    this.followStatement(blocks, { operation: 'extend', source, written: itemPlaces(values) });
  }

  /** The blocks of a file up to syntax 1.5.x replaced values of its parent. */
  followBlocks({ before, after }: ChangedBlocks): void {
    this.takeEvents();
    const changes = compareProvenance(before, after);
    const removed = changes.removed.map((value) => ({
      ...value,
      source: this.importedSources.get(value.path) ?? value.source,
    }));
    this.addRemoved({ ...changes, removed }, { operation: 'declaration' }, new Map());
  }

  /** Remember where the blocks of the file write their values, before a statement changes them. */
  declare(
    written: readonly Pick<CanonicalBlock, 'name' | 'body' | 'loc'>[],
    after: readonly Block[]
  ): void {
    this.takeEvents();
    for (const { name, body, loc } of written) {
      const own = new Set([loc, ...placesOf(name, body).values()].map(sourceKey));
      for (const block of after.filter((candidate) => candidate.name === name)) {
        for (const [path, source] of [
          [name, block.loc] as const,
          ...placesOf(name, bodyOf(block)),
        ]) {
          if (!own.has(sourceKey(source))) continue;
          this.events.push({ path, operation: 'declaration', action: 'selected', source });
        }
      }
    }
  }

  /** The SKILL.md files gave values to the skills. Such a value knows its place in the file. */
  followNativeSkills(after: readonly Block[]): void {
    this.takeEvents();
    const body = after.find(({ name }) => name === 'skills')?.canonicalBody;
    for (const skill of body?.entries ?? []) {
      if (skill.type !== 'FieldEntry' || skill.value.type !== 'ObjectValueNode') continue;
      for (const { name, value, loc } of skill.value.fields) {
        if (name.startsWith('__') || value.loc.file === loc.file) continue;
        const path = `skills.${skill.name}.${name}`;
        this.events.push({
          path,
          operation: 'declaration',
          action: 'replaced',
          source: value.loc,
        });
        this.corrected.set(path, { inAst: loc, written: value.loc });
      }
    }
  }

  /**
   * The traces of the resolved file.
   *
   * @param orderedFile - The file whose statements were applied in the order in which they are
   *   written. Without it the steps are in the order of the phases: imports, declarations, then
   *   extensions.
   */
  collect(input: ProgramInput, entry: string, orderedFile?: string): CollectedProvenance {
    this.takeEvents();
    const imported = groupByPath(this.entries, (item) => item.entry.path);
    const events = groupByPath(this.events, ({ path }) => path);
    const entries = [...collectEntries(input).values()].map((value) =>
      this.historyOf(
        value,
        imported.get(value.path) ?? [],
        events.get(value.path) ?? [],
        orderedFile
      )
    );
    entries.sort(pathSort);
    return {
      provenance: { version: 1, entry, entries },
      contributions: collectProvenance(input, {
        entry,
        inherited: this.recordedEntries,
        events: this.recordedEvents,
      }),
    };
  }

  private historyOf(
    { path, kind, source }: MutableProvenanceEntry,
    imported: readonly ImportedEntry[],
    events: readonly ProvenanceEvent[],
    orderedFile: string | undefined
  ): ProvenanceEntry {
    const corrected = this.corrected.get(path);
    const written =
      corrected && sourceKey(corrected.inAst) === sourceKey(source) ? corrected.written : source;
    const isImported = imported.some(
      ({ entry, place }) => isAt(place, source) || isAt(entry.source, written)
    );
    const history = uniqueByIdentity(imported.flatMap(({ entry }) => entry.history));
    if (!isImported) {
      let declared: ProvenanceEvent | undefined;
      for (const event of events) {
        if (isDeclared(event)) declared = event;
      }
      history.push(declarationStep(declared?.source ?? written, 'selected'));
    }
    const changes = uniqueByIdentity(events.filter((event) => !isDeclared(event)));
    history.push(...changes.map(eventStep));
    return {
      path,
      kind,
      source: cloneLocation(written),
      history: orderedFile ? inStatementOrder(history, orderedFile) : history,
    };
  }

  /** The merge of an import and its statement ask for the same blocks, one after the other. */
  private compare(blocks: ChangedBlocks): ProvenanceChanges {
    const last = this.compared;
    if (
      last &&
      hasSameBlocks(last.blocks.before, blocks.before) &&
      hasSameBlocks(last.blocks.after, blocks.after)
    ) {
      return last.changes;
    }
    const changes = compareProvenance(blocks.before, blocks.after);
    this.compared = { blocks, changes };
    return changes;
  }

  /** The events which the resolver recorded since the last call. */
  private takeEvents(): ProvenanceEvent[] {
    const added = this.recordedEvents.slice(this.followed);
    this.followed = this.recordedEvents.length;
    this.events.push(...added);
    return added;
  }

  private followStatement(blocks: ChangedBlocks, statement: ChangingStatement): void {
    const changes = this.compare(blocks);
    const own = this.ownEvents(changes);
    const byPath = new Map<string, ProvenanceEvent>();
    for (const event of own) {
      if (event.operation === statement.operation) byPath.set(event.path, event);
    }
    const isImport = statement.operation === 'inherit' || statement.operation === 'use';
    const before = (isImport && this.correctedBefore) || this.corrected;
    const removed = changes.removed.map((value) => ({
      ...value,
      source: before.get(value.path)?.written ?? value.source,
    }));
    this.events = this.events.flatMap((event) => {
      const path = movedPath(event.path, changes.moved);
      return path === undefined ? [] : [path === event.path ? event : { ...event, path }];
    });
    this.events.push(...own);
    // The merge of an import has followed them already
    if (!isImport || !this.correctedBefore) this.corrected = this.followCorrections(changes);
    this.correctedBefore = undefined;
    const oldValues = new PlacedValues(blocks.before);
    for (const item of changes.misplaced) {
      this.correct(item, oldValues, before, changes, statement, byPath);
    }
    this.correctOverridden(own, changes);
    if (statement.block) this.declare([statement.block], blocks.after);
    this.addRemoved({ ...changes, removed }, statement, byPath);
    if (!isImport) this.entries = this.followEntries(this.entries, changes);
  }

  /**
   * The events of a statement, at the values which it wrote. A text can have another index in the
   * block, and a merge can put a field next to a text, below `properties`.
   */
  private ownEvents({ places }: ProvenanceChanges): ProvenanceEvent[] {
    const own = this.recordedEvents.slice(this.followed);
    this.followed = this.recordedEvents.length;
    const pathsAt = groupByPath([...places.keys()], (path) => sourceKey(places.get(path)!));
    return own.map((event) => {
      const isText = /^[^.[]+\.text\[\d+\]$/.test(event.path);
      if (!isText && places.has(event.path)) return event;
      const isSame = isText
        ? (other: string): boolean => /\.text\[\d+\]$/.test(other)
        : (other: string): boolean => other.endsWith(event.path.slice(event.path.lastIndexOf('.')));
      const path = pathsAt.get(sourceKey(event.source))?.find(isSame);
      return path === undefined ? event : { ...event, path };
    });
  }

  private followEntries(
    entries: readonly ImportedEntry[],
    { moved }: ProvenanceChanges
  ): ImportedEntry[] {
    if (moved.size === 0) return [...entries];
    return entries.flatMap((item) => {
      const path = movedPath(item.entry.path, moved);
      if (path === undefined) return [];
      return [path === item.entry.path ? item : { ...item, entry: { ...item.entry, path } }];
    });
  }

  /** The corrections of the values which still have the same place in the AST. */
  private followCorrections({
    moved,
    changed,
    places,
  }: ProvenanceChanges): Map<string, CorrectedPlace> {
    return new Map(
      [...this.corrected].flatMap(([oldPath, corrected]): [string, CorrectedPlace][] => {
        const path = movedPath(oldPath, moved);
        // An import can bring another value, with the place which the AST had before
        if (path === undefined || changed.has(path)) return [];
        const isChanged = places.has(path.split(/[.[]/)[0]!);
        const inAst = places.get(path);
        const isSame = inAst && sourceKey(inAst) === sourceKey(corrected.inAst);
        return isSame || !isChanged ? [[path, corrected]] : [];
      })
    );
  }

  /** Correct the place of a list item, and of the values in it. */
  private correct(
    { path, from, text }: MisplacedItem,
    oldValues: PlacedValues,
    corrected: ReadonlyMap<string, CorrectedPlace>,
    { places }: ProvenanceChanges,
    { written }: ChangingStatement,
    events: ReadonlyMap<string, ProvenanceEvent>
  ): void {
    if (from === undefined) {
      const source = written.get(text);
      const event = nearestEvent(events, path);
      if (!source || !event) return;
      this.corrected.set(path, { inAst: places.get(path)!, written: source });
      this.events.push({ ...event, path, source });
      return;
    }
    for (const [rest, place] of oldValues.below(from)) {
      const inAst = places.get(path + rest);
      if (!inAst) continue;
      const written = corrected.get(from + rest)?.written ?? place;
      this.corrected.set(path + rest, { inAst, written });
    }
  }

  /** An `@override` of a field does not change its place in the AST. */
  private correctOverridden(
    events: readonly ProvenanceEvent[],
    { places }: ProvenanceChanges
  ): void {
    for (const { operation, path, target, source } of events) {
      if (operation !== 'override' || path !== target) continue;
      const inAst = places.get(path);
      if (inAst) this.corrected.set(path, { inAst, written: source });
    }
  }

  /**
   * Add the `removed` steps of a statement. A value which is gone has no entry of its own, so
   * the step is on the value which had it and names the old path and place.
   */
  private addRemoved(
    { removed, places }: Pick<ProvenanceChanges, 'removed' | 'places'>,
    { operation, source }: Pick<ChangingStatement, 'operation' | 'source'>,
    events: ReadonlyMap<string, ProvenanceEvent>
  ): void {
    for (const { parent, ...value } of removed) {
      const own = nearestEvent(events, parent);
      const place = own?.source ?? source ?? places.get(parent)!;
      this.events.push({
        path: parent,
        operation,
        action: 'removed',
        source: cloneLocation(place),
        ...(own?.strategy ? { strategy: own.strategy } : {}),
        ...(own?.target ? { target: own.target } : {}),
        removed: value,
      });
    }
  }
}
