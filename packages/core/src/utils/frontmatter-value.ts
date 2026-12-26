import type { Value } from '../types/index.js';
import { isNodeOfType } from './content-nodes.js';

/**
 * A `.prs` value as the plain data which a SKILL.md frontmatter holds.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function frontmatterValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(frontmatterValue);
  if (typeof value !== 'object' || value === null) return value;
  if (isNodeOfType(value, 'TextContent')) return value.value;
  if (isNodeOfType(value, 'TemplateExpression')) return `{{${value.name}}}`;
  // A SKILL.md contract has no range type.
  if (isNodeOfType(value, 'TypeExpression')) {
    return value.kind === 'range' ? 'number' : value.kind;
  }

  const result = Object.create(null) as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) {
    result[key] = frontmatterValue(item);
  }
  return result;
}

/**
 * A field of a `.prs` contract as a SKILL.md frontmatter holds it. `enum("a", "b")`
 * sets the options through the type.
 *
 * @internal Shared by the packages, not part of the API.
 */
export function frontmatterField(field: Record<string, Value>): Record<string, unknown> {
  const plain = frontmatterValue(field) as Record<string, unknown>;
  const type = field['type'];
  if (isNodeOfType(type, 'TypeExpression') && plain['options'] === undefined) {
    const options = type.constraints?.options;
    if (options !== undefined) plain['options'] = frontmatterValue(options);
  }
  return plain;
}
