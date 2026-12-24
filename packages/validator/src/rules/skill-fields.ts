import { isNodeOfType, isParserNode, type Value } from '@promptscript/core';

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
