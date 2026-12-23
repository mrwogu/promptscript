import type { Value } from '../types/index.js';

/**
 * The text of a field that holds one string. A text block counts, and so does a
 * parameter that is not bound, which is printed by its name.
 *
 * @internal
 */
export function textField(value: Value | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (value.type === 'TextContent' && typeof value.value === 'string') return value.value.trim();
  if (value.type === 'TemplateExpression' && typeof value['name'] === 'string') {
    return `{{${value['name']}}}`;
  }
  return undefined;
}
