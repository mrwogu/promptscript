import type { Value } from '@promptscript/core';

/**
 * The text of a field that holds one string. A text block counts, and so does a
 * parameter that is not bound, which is printed by its name.
 */
export function textField(value: Value | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (value.type === 'TextContent' && typeof value.value === 'string') return value.value.trim();
  if (value.type === 'TemplateExpression' && 'name' in value) return `{{${String(value.name)}}}`;
  return undefined;
}
