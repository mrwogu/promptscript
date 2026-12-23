import type { TemplateExpression, TypeExpression, Value } from '@promptscript/core';

function typeText({ kind, params, constraints }: TypeExpression): string {
  const { min, max, options } = constraints ?? {};
  if (kind === 'range' && min !== undefined && max !== undefined) return `range(${min}..${max})`;
  if (kind === 'enum' && options) {
    return `enum(${options.map((option) => JSON.stringify(option)).join(', ')})`;
  }
  return params?.length ? `${kind}(${params.map(String).join(', ')})` : kind;
}

/**
 * The source text of a type name (`range(1..5)`) or an unresolved placeholder
 * (`{{name}}`), undefined for any other value. The node itself holds the path
 * of the source file, so it must never reach the output.
 *
 * Prompt bundles print this text too, so their hashes depend on it.
 */
export function nodeText(value: Value): string | undefined {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined;
  if (value.type === 'TypeExpression' && 'kind' in value) return typeText(value as TypeExpression);
  if (value.type === 'TemplateExpression' && 'name' in value) {
    return `{{${(value as TemplateExpression).name}}}`;
  }
  return undefined;
}
