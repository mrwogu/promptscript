import { blockContentToBody, reconcileBlockBody, valueNodeToValue } from './canonical-ast.js';
import type { ResolvedPhase } from './skill-composition.js';
import type {
  ArrayElementNode,
  Block,
  BlockBody,
  FieldEntry,
  MixedContent,
  ObjectContent,
  ObjectFieldNode,
  SourceLocation,
  ValueNode,
} from './types/index.js';
import { joinedPlaces } from './utils/source-location.js';
import { textList } from './utils/text-field.js';
import { skillTools } from './utils/tool-list.js';

/** The fields of a skill which are lists, and to which phases add their items. */
const PHASE_LISTS = ['allowedTools', 'references', 'requires'] as const;

/** The places of each item of a list, in the order in which it is written. */
type ItemPlaces = ReadonlyMap<string, readonly SourceLocation[]>;

/**
 * The places of the items in the lists of a skill.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillListPlaces {
  readonly allowedTools: ReadonlyMap<string, readonly SourceLocation[]>;
  readonly references: ReadonlyMap<string, readonly SourceLocation[]>;
  readonly requires: ReadonlyMap<string, readonly SourceLocation[]>;
}

/** The value with a name. The last one counts when it is written twice. */
function valueOf(
  fields: readonly (FieldEntry | ObjectFieldNode)[],
  name: string
): ValueNode | undefined {
  return [...fields].reverse().find((field) => field.name === name)?.value;
}

/** The items in a value. Only a list of tools can be written as one text. */
function itemsOf(node: ValueNode, isWhole: boolean): string[] {
  const value = valueNodeToValue(node);
  return textList(isWhole ? skillTools(value) : [value]);
}

function itemPlaces(list: ValueNode | undefined): ItemPlaces {
  const places = new Map<string, SourceLocation[]>();
  const values = list?.type === 'ArrayValueNode' ? list.elements.map(({ value }) => value) : [list];
  for (const node of values) {
    if (!node) continue;
    for (const item of itemsOf(node, node === list)) {
      places.set(item, [...(places.get(item) ?? []), node.loc]);
    }
  }
  return places;
}

/**
 * The places of the items in the lists of a skill of a `@skills` block.
 *
 * @internal Shared by the resolvers.
 */
export function skillListPlaces(name: string, { canonicalBody }: Block): SkillListPlaces {
  const entries = canonicalBody?.entries.filter((entry) => entry.type === 'FieldEntry') ?? [];
  const skill = valueOf(entries, name);
  const fields = skill?.type === 'ObjectValueNode' ? skill.fields : [];
  return {
    allowedTools: itemPlaces(valueOf(fields, 'allowedTools')),
    references: itemPlaces(valueOf(fields, 'references')),
    requires: itemPlaces(valueOf(fields, 'requires')),
  };
}

/** The list of a composed skill. An item which both a phase and the skill write has all places. */
function placedList(list: ValueNode, own: ItemPlaces, phases: readonly ItemPlaces[]): ValueNode {
  if (list.type !== 'ArrayValueNode') return list;
  const written = new Map<string, number>();
  const elements = list.elements.map((element): ArrayElementNode => {
    const item = textList([valueNodeToValue(element.value)]).join('');
    const count = written.get(item) ?? 0;
    written.set(item, count + 1);
    const added = count === 0 ? phases.flatMap((places) => places.get(item) ?? []) : [];
    const ownPlace = own.get(item)?.[count];
    const [first, ...others] = ownPlace ? [ownPlace, ...added] : added;
    if (!first) return element;
    const loc = joinedPlaces(first, others);
    return { ...element, value: { ...element.value, loc }, loc };
  });
  return { ...list, elements };
}

/**
 * The canonical body of a `@skills` block after a composition. An item which a phase adds to a
 * list keeps its place in the file of the phase.
 *
 * @param content - The content of the block with the phases in it
 * @param skillNames - The skills which got the phases. Every skill of the block when it is not set.
 * @internal Shared by the resolvers.
 */
export function composedBody(
  block: Block,
  content: ObjectContent | MixedContent,
  phases: readonly Pick<ResolvedPhase, 'listPlaces'>[],
  skillNames: ReadonlySet<string> | undefined
): BlockBody {
  const body = reconcileBlockBody(
    block.canonicalBody ?? blockContentToBody(block.content),
    content
  );
  const entries = body.entries.map((entry) => {
    if (entry.type !== 'FieldEntry' || entry.value.type !== 'ObjectValueNode') return entry;
    if (skillNames && !skillNames.has(entry.name)) return entry;
    const own = skillListPlaces(entry.name, block);
    const fields = entry.value.fields.map((field) => {
      const key = PHASE_LISTS.find((name) => name === field.name);
      if (!key) return field;
      const added = phases.map(
        ({ listPlaces }) => listPlaces?.[key] ?? new Map<string, SourceLocation[]>()
      );
      return { ...field, value: placedList(field.value, own[key], added) };
    });
    return { ...entry, value: { ...entry.value, fields } };
  });
  return { ...body, entries };
}
