import { TEXT_PARTS, valueNodeToValue, textField } from '@promptscript/core';
import type { Block, BlockBody, SourceLocation, ValueNode } from '@promptscript/core';
import { fieldValue, skillNode, writtenLoc } from './skills.js';

function itemText(node: ValueNode): string | undefined {
  return textField(valueNodeToValue(node));
}

/** Where each path in the `references` of a skill is written. */
export function listedItems(block: Block, skillName: string): Map<string, SourceLocation> {
  const list = fieldValue(skillNode(block, skillName), 'references');
  const places = new Map<string, SourceLocation>();
  for (const { value } of list?.type === 'ArrayValueNode' ? list.elements : []) {
    const path = itemText(value);
    if (path !== undefined && !places.has(path)) places.set(path, writtenLoc(value));
  }
  return places;
}

/** Where the paths in the `references` of a skill can be written. */
export interface ReferencePlaces {
  /** The item of each path in the list. */
  readonly items: ReadonlyMap<string, SourceLocation>;
  /** The places for a path without an item, best first: field, skill, phases, block. */
  readonly around: readonly SourceLocation[];
}

export function referencePlaces(block: Block, skillName: string): ReferencePlaces {
  const skill = skillNode(block, skillName);
  const list = fieldValue(skill, 'references');
  const phases = fieldValue(skill, '__composedFrom');
  const definitions = phases ? valueNodeToValue(phases) : [];
  const around = [
    list?.loc,
    skill?.loc,
    ...(Array.isArray(definitions) ? definitions : []).map(
      (phase) => (phase as unknown as { definitionLoc?: SourceLocation }).definitionLoc
    ),
    block.loc,
  ].filter((loc) => loc !== undefined);
  return { items: listedItems(block, skillName), around };
}

/**
 * The body of a `@skills` block with the place in the file of the phase on each path which a
 * phase added. The position stays the one of the composition.
 *
 * @param before - The block before the composition
 * @param places - Where the phases list each path
 */
export function withItemPlaces(
  body: BlockBody,
  before: Block,
  places: ReadonlyMap<string, SourceLocation>
): BlockBody {
  if (places.size === 0) return body;
  const placed = (own: ReadonlyMap<string, unknown>, list: ValueNode): ValueNode => {
    if (list.type !== 'ArrayValueNode') return list;
    const elements = list.elements.map((element) => {
      const text = itemText(element.value);
      const loc = text === undefined || own.has(text) ? undefined : places.get(text);
      if (text === undefined || !loc) return element;
      const { value } = element;
      return {
        ...element,
        value: { ...value, loc: { ...value.loc, [TEXT_PARTS]: [{ text, loc }] } },
      };
    });
    return { ...list, elements };
  };
  const entries = body.entries.map((entry) => {
    if (entry.type !== 'FieldEntry' || entry.value.type !== 'ObjectValueNode') return entry;
    const own = listedItems(before, entry.name);
    const fields = entry.value.fields.map((field) =>
      field.name === 'references' ? { ...field, value: placed(own, field.value) } : field
    );
    return { ...entry, value: { ...entry.value, fields } };
  });
  return { ...body, entries };
}
