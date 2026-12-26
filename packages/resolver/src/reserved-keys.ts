import { BOUND_NAMES_KEY, FILE_VALUES_KEY, ResolveError } from '@promptscript/core';
import type { Program, SourceLocation } from '@promptscript/core';

/** Keys which the resolver writes on a skill while it resolves files. */
const RESERVED_KEYS: ReadonlySet<unknown> = new Set([FILE_VALUES_KEY, BOUND_NAMES_KEY]);

export function isReservedKey(name: string): boolean {
  return RESERVED_KEYS.has(name);
}

export function reservedKeyMessage(key: string): string {
  return `The key "${key}" is reserved. Rename or remove it.`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Whether a node or an object names a reserved key, as a field or in a target path. */
function reservedKeyOf(value: Record<string, unknown>): string | undefined {
  const target = value['targetPath'];
  const names = [
    ...Object.keys(value),
    value['type'] === 'ObjectFieldNode' || value['type'] === 'FieldEntry' ? value['name'] : '',
    ...(typeof target === 'string' ? target.split('.') : []),
  ];
  return names.find((name) => RESERVED_KEYS.has(name)) as string | undefined;
}

/**
 * Errors for reserved keys which a .prs file writes. Such a key would switch the
 * check for undefined variables off.
 */
export function reservedKeyErrors(ast: Program): ResolveError[] {
  const errors = new Map<string, ResolveError>();
  const visit = (value: unknown, above: SourceLocation): void => {
    if (!isObject(value)) return;
    const own = value['loc'];
    const loc = isObject(own) && 'line' in own ? (own as unknown as SourceLocation) : above;
    const key = Array.isArray(value) ? undefined : reservedKeyOf(value);
    if (key !== undefined && !errors.has(key)) {
      errors.set(key, new ResolveError(reservedKeyMessage(key), loc));
    }
    for (const child of Object.values(value)) visit(child, loc);
  };
  visit(ast, ast.loc);
  return [...errors.values()];
}

/**
 * The program without the reserved keys. A file which another file uses keeps
 * them. Parts without such a key stay the same objects.
 */
export function withoutReservedKeys(ast: Program, isEntry: boolean): Program {
  return isEntry ? (omitReserved(ast) as Program) : ast;
}

function omitReserved(value: unknown): unknown {
  if (!isObject(value)) return value;
  if (Array.isArray(value)) {
    const kept = value
      .filter((item) => !isObject(item) || !isReservedField(item))
      .map((item) => omitReserved(item));
    return isUnchanged(value, kept) ? value : kept;
  }
  const entries = Object.entries(value);
  const kept = entries
    .filter(([key]) => !RESERVED_KEYS.has(key))
    .map(([key, item]) => [key, omitReserved(item)] as const);
  const isSame = isUnchanged(
    entries.map(([, item]) => item),
    kept.map(([, item]) => item)
  );
  return isSame ? value : Object.fromEntries(kept);
}

function isReservedField(node: Record<string, unknown>): boolean {
  return node['type'] === 'ObjectFieldNode' && RESERVED_KEYS.has(node['name']);
}

function isUnchanged(before: readonly unknown[], after: readonly unknown[]): boolean {
  return before.length === after.length && before.every((item, index) => item === after[index]);
}
