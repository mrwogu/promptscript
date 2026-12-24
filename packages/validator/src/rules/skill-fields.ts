import {
  isNodeOfType,
  isParserNode,
  type Block,
  type Program,
  type SourceLocation,
  type Value,
} from '@promptscript/core';

/**
 * The fields of a definition below a skill, or of a map of definitions. A value with a text and
 * fields has them in `properties`.
 *
 * @returns undefined when the value has no fields
 */
export function skillFields(value: unknown): Record<string, Value> | undefined {
  const fields = isNodeOfType(value, 'MixedContent') ? value.properties : value;
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return undefined;
  return isParserNode(fields) ? undefined : (fields as Record<string, Value>);
}

/**
 * The fields of a skill. A skill which is a text can also have its fields next to the text.
 */
export function skillEntry(value: unknown): Record<string, Value> | undefined {
  if (isNodeOfType(value, 'TextContent')) return value as unknown as Record<string, Value>;
  return skillFields(value);
}

/**
 * The entries of a block of named definitions. A block which also has a text has them in
 * `properties`, like a block without one.
 */
export function blockEntries(block: Block | undefined): Record<string, Value> {
  const content = block?.content;
  return content?.type === 'ObjectContent' || content?.type === 'MixedContent'
    ? content.properties
    : {};
}

/**
 * The skills of a program which can have fields, with the place of their block.
 */
export function skillObjects(
  ast: Program
): { skillName: string; skill: Record<string, unknown>; loc: SourceLocation }[] {
  const block = ast.blocks.find((b) => b.name === 'skills');
  if (!block) return [];
  return Object.entries(blockEntries(block)).flatMap(([skillName, skill]) =>
    typeof skill === 'object' && skill !== null && !Array.isArray(skill)
      ? [{ skillName, skill: skill as Record<string, unknown>, loc: block.loc }]
      : []
  );
}

/** The string of a text block. Any other value stays as it is. */
export function textOf(value: Value | undefined): Value | undefined {
  return isNodeOfType(value, 'TextContent') ? value.value.trim() : value;
}

/** The strings and text blocks of a list. Any other value gives an empty list. */
export function textsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(textOf).filter((text) => typeof text === 'string');
}
