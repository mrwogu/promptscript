import {
  ONLY_FOR_FRONTMATTER_KEY,
  ResolveError,
  splitToolList,
  valueKind,
} from '@promptscript/core';
import type { SourceLocation, Value } from '@promptscript/core';

/**
 * Agent fields copied from a discovered agent file as they are.
 * `description`, `tools` and `targets` have their own handling.
 */
const AGENT_STRING_FIELDS = [
  'model',
  'reasoningEffort',
  'specModel',
  'specReasoningEffort',
  'permissionMode',
  'memory',
  'isolation',
] as const;
/** The list fields, with what their items name. */
const AGENT_LIST_FIELDS = [
  ['disallowedTools', 'tool'],
  ['skills', 'skill'],
  ['mcpServers', 'MCP server'],
] as const;
const AGENT_TARGET_FIELDS = ['tools', 'disallowedTools', 'model', 'reasoningEffort'] as const;

function fileLocation(file: string): SourceLocation {
  return { file, line: 1, column: 1, offset: 0 };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a tool list field. Accepts a YAML list or a comma separated string.
 * A single name without commas stays a string, because Factory uses it for
 * tool categories such as `read-only`.
 *
 * @param label - The field as a message names it, for example `Agent field tools`
 * @param named - What the items of the list name
 * @throws ResolveError when the value is not a string or a list of strings
 * @internal
 */
export function readToolsField(
  value: unknown,
  label: string,
  sourceFile: string,
  named = 'tool'
): string | string[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') return undefined;
    if (!trimmed.includes(',')) return trimmed;
    return splitToolList(trimmed);
  }
  if (Array.isArray(value)) {
    const items: string[] = [];
    for (const [index, item] of value.entries()) {
      if (typeof item !== 'string') {
        throw new ResolveError(
          `${label} must be a list of ${named} names, found ${valueKind(item)} as item ${index + 1}`,
          fileLocation(sourceFile)
        );
      }
      if (item.trim() !== '') items.push(item.trim());
    }
    return items;
  }
  throw new ResolveError(
    `${label} must be a list of ${named} names or a comma separated string, found ${valueKind(value)}`,
    fileLocation(sourceFile)
  );
}

function readStringField(value: unknown, label: string, sourceFile: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string') return value.trim() === '' ? undefined : value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  throw new ResolveError(
    `${label} must be a string, found ${valueKind(value)}`,
    fileLocation(sourceFile)
  );
}

function readListField(
  value: unknown,
  label: string,
  sourceFile: string,
  named: string
): string[] | undefined {
  const names = readToolsField(value, label, sourceFile, named);
  if (names === undefined) return undefined;
  return typeof names === 'string' ? splitToolList(names) : names;
}

/**
 * Read the `only-for` field. A field without a name, or with a value which is none, gives an
 * empty list. The validator reports it, but only in a project whose syntax version has target
 * lists. Without the field the entry would go to every target.
 *
 * @internal
 */
export function readTargetList(fields: Record<string, unknown>): string[] | undefined {
  if (!Object.hasOwn(fields, ONLY_FOR_FRONTMATTER_KEY)) return undefined;
  const value = fields[ONLY_FOR_FRONTMATTER_KEY] ?? [];
  const names: unknown[] = typeof value === 'string' ? value.split(',') : [value].flat();
  const targets = names.filter((name) => typeof name === 'string');
  if (targets.length < names.length) return [];
  return targets.map((name) => name.trim()).filter(Boolean);
}

function readTargetOverrides(
  value: unknown,
  sourceFile: string
): Record<string, Value> | undefined {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) {
    throw new ResolveError(
      `Agent field targets must be a mapping of target name to overrides, found ${valueKind(value)}`,
      fileLocation(sourceFile)
    );
  }
  const result: Record<string, Value> = {};
  for (const [target, overrides] of Object.entries(value)) {
    result[target] = readTargetEntry(target, overrides, sourceFile);
  }
  return result;
}

function readTargetEntry(
  target: string,
  overrides: unknown,
  sourceFile: string
): Record<string, Value> {
  if (!isRecord(overrides)) {
    throw new ResolveError(
      `Agent field targets.${target} must be a mapping, found ${valueKind(overrides)}`,
      fileLocation(sourceFile)
    );
  }
  const entry: Record<string, Value> = {};
  for (const field of AGENT_TARGET_FIELDS) {
    if (!(field in overrides)) continue;
    const raw = overrides[field];
    const label = `Agent field targets.${target}.${field}`;
    const parsed =
      field === 'tools' || field === 'disallowedTools'
        ? readToolsField(raw, label, sourceFile)
        : readStringField(raw, label, sourceFile);
    if (parsed !== undefined) entry[field] = parsed;
  }
  return entry;
}

/**
 * Build agent properties from parsed frontmatter fields. `description`,
 * `tools` and `targets` are validated; other known fields are copied.
 *
 * @internal
 */
export function agentPropsFromFrontmatter(
  fields: Record<string, unknown>,
  sourceFile: string
): Record<string, Value> {
  const props: Record<string, Value> = {};
  const description = readStringField(fields['description'], 'Agent field description', sourceFile);
  if (description !== undefined) props['description'] = description;

  const tools = readToolsField(fields['tools'], 'Agent field tools', sourceFile);
  if (tools !== undefined) props['tools'] = tools;

  for (const field of AGENT_STRING_FIELDS) {
    const value = readStringField(fields[field], `Agent field ${field}`, sourceFile);
    if (value !== undefined) props[field] = value;
  }
  for (const [field, named] of AGENT_LIST_FIELDS) {
    const value = readListField(fields[field], `Agent field ${field}`, sourceFile, named);
    if (value !== undefined) props[field] = value;
  }
  if (typeof fields['maxTurns'] === 'number') props['maxTurns'] = fields['maxTurns'];
  if (fields['background'] === true) props['background'] = true;

  const onlyFor = readTargetList(fields);
  if (onlyFor !== undefined) props['onlyFor'] = onlyFor;
  const targets = readTargetOverrides(fields['targets'], sourceFile);
  if (targets !== undefined) props['targets'] = targets;
  return props;
}

/**
 * Build command properties from parsed frontmatter fields.
 *
 * @internal
 */
export function commandPropsFromFrontmatter(
  fields: Record<string, unknown>,
  sourceFile: string
): Record<string, Value> {
  const props: Record<string, Value> = {};
  const description = readStringField(
    fields['description'],
    'Command field description',
    sourceFile
  );
  if (description !== undefined) props['description'] = description;
  const argumentHint = readStringField(
    fields['argument-hint'],
    'Command field argument-hint',
    sourceFile
  );
  if (argumentHint !== undefined) props['argumentHint'] = argumentHint;
  const allowedTools = readListField(
    fields['allowed-tools'],
    'Command field allowed-tools',
    sourceFile,
    'tool'
  );
  if (allowedTools !== undefined) props['allowedTools'] = allowedTools;
  const model = readStringField(fields['model'], 'Command field model', sourceFile);
  if (model !== undefined) props['model'] = model;
  const onlyFor = readTargetList(fields);
  if (onlyFor !== undefined) props['onlyFor'] = onlyFor;
  return props;
}
