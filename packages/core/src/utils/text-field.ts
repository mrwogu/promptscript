import type { Value } from '../types/index.js';
import { isNodeOfType } from './content-nodes.js';

/**
 * The text of a field that holds one string. A text block counts, and so does a
 * parameter that is not bound, which is printed by its name.
 *
 * @internal
 */
export function textField(value: Value | undefined): string | undefined {
  if (typeof value === 'string') return value;
  if (isNodeOfType(value, 'TextContent')) return value.value.trim();
  return isNodeOfType(value, 'TemplateExpression') ? `{{${value.name}}}` : undefined;
}
