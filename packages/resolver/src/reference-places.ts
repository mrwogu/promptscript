import { valueNodeToValue, textField } from '@promptscript/core';
import type { Block, SourceLocation, Value, ValueNode } from '@promptscript/core';
import { writtenLoc } from './skill-prs-fields.js';
import { fieldValue, skillNode } from './skills.js';

function itemText(node: ValueNode): string | undefined {
  return textField(valueNodeToValue(node));
}

/** Where each path in the `references` of a skill is written. */
function listedItems(block: Block, skillName: string): Map<string, SourceLocation> {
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
  const definitions =
    phases?.type === 'ArrayValueNode' ? (valueNodeToValue(phases) as Value[]) : [];
  const around = [
    list?.loc,
    skill?.loc,
    ...definitions.map(
      (phase) => (phase as unknown as { definitionLoc?: SourceLocation }).definitionLoc
    ),
    block.loc,
  ].filter((loc) => loc !== undefined);
  return { items: listedItems(block, skillName), around };
}
