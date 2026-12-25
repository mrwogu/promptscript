import { isNodeOfType, isTextContent, skillTools, TEXT_PARTS } from '@promptscript/core';
import type { Value, ValueNode } from '@promptscript/core';

/** The fields of a skill in a `.prs` file, with their names in the frontmatter of `SKILL.md`. */
const PRS_FIELDS: ReadonlyMap<string, string> = new Map([
  ['allowedTools', 'allowed-tools'],
  ['userInvocable', 'user-invocable'],
  ['disableModelInvocation', 'disable-model-invocation'],
  ['argumentHint', 'argument-hint'],
  ['context', 'context'],
  ['agent', 'agent'],
  ['model', 'model'],
  ['license', 'license'],
  ['compatibility', 'compatibility'],
  ['metadata', 'metadata'],
]);

const SKILL_KEYS: ReadonlyMap<string, string> = new Map(
  [...PRS_FIELDS].map(([skillKey, yamlKey]) => [yamlKey, skillKey])
);

/** The name in a `.prs` file of a frontmatter key. */
export function skillKeyOf(yamlKey: string): string {
  return SKILL_KEYS.get(yamlKey) ?? yamlKey;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether a record is a text, type or template node and not a plain object. */
export function isValueNode(value: Record<string, unknown>): boolean {
  return (
    isTextContent(value) ||
    isNodeOfType(value, 'TypeExpression') ||
    isNodeOfType(value, 'TemplateExpression')
  );
}

/** Convert a .prs value to plain data that can be written as YAML. */
export function toFrontmatterValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toFrontmatterValue);
  if (!isRecord(value)) return value;
  if (isTextContent(value)) return value.value;
  if (isNodeOfType(value, 'TemplateExpression')) return `{{${value.name}}}`;
  // A SKILL.md contract has no range type.
  if (isNodeOfType(value, 'TypeExpression')) {
    return value.kind === 'range' ? 'number' : value.kind;
  }

  const result = Object.create(null) as Record<string, unknown>;
  for (const [key, item] of Object.entries(value)) {
    result[key] = toFrontmatterValue(item);
  }
  return result;
}

/** The files in which the texts of a value are written. */
function textFiles(node: ValueNode): string[] {
  if (node.type === 'ObjectValueNode') return node.fields.flatMap(({ value }) => textFiles(value));
  if (node.type === 'ArrayValueNode') return node.elements.flatMap(({ value }) => textFiles(value));
  if (node.type === 'ScalarValueNode' && typeof node.value !== 'string') return [];
  return [(node.loc[TEXT_PARTS]?.[0]?.loc ?? node.loc).file];
}

/**
 * Whether a skill file gave the whole value, and no `.prs` file wrote a part of it.
 * It can be the file of an import, which does not win over another skill file.
 */
export function isFromSkillFile(node: ValueNode | undefined): boolean {
  const files = node ? textFiles(node) : [];
  return files.length > 0 && files.every((file) => file.endsWith('.md'));
}

/** The value which the frontmatter gets, or undefined for a field without a value. */
function writtenValue(yamlKey: string, value: Value | undefined): unknown {
  if (yamlKey === 'allowed-tools') return skillTools(value);
  const plain = toFrontmatterValue(value);
  if (plain === undefined || plain === null) return undefined;
  if (typeof plain === 'string' && plain.trim() === '') return undefined;
  if (yamlKey !== 'metadata' || !isRecord(plain)) return plain;
  // The metadata of a SKILL.md has only texts
  return Object.fromEntries(
    Object.entries(plain).map(([key, item]) => [
      key,
      typeof item === 'number' || typeof item === 'boolean' ? String(item) : item,
    ])
  );
}

/** The value as a text to compare, without the parts which mean nothing. */
function comparable(yamlKey: string, value: unknown): string {
  if (yamlKey === 'allowed-tools') {
    const names = new Set(skillTools(value as Value));
    return JSON.stringify([...names].sort((first, second) => first.localeCompare(second)));
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(([key, item]) => [key, comparable('', item)]);
    return JSON.stringify(entries.sort(([first], [second]) => first!.localeCompare(second!)));
  }
  return typeof value === 'string' ? value.trim() : (JSON.stringify(value) ?? '');
}

/** What decides which fields of a skill a `.prs` file wrote. */
export interface PrsFieldSource {
  /** The .prs value of a key. */
  prsValue: (key: string) => ValueNode | undefined;
  /** The parameters of the skill. A value with such a name is an argument and not a field. */
  params: readonly string[];
}

/**
 * The fields of a skill which `.prs` files write with another value than the frontmatter,
 * by their frontmatter keys. A target maps the model itself, so it is only replaced and
 * never added.
 */
export function changedPrsFields(
  skill: Record<string, Value>,
  written: Record<string, unknown>,
  { prsValue, params }: PrsFieldSource
): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  for (const [skillKey, yamlKey] of PRS_FIELDS) {
    const isKnown = Object.hasOwn(written, yamlKey);
    if (params.includes(skillKey) || (yamlKey === 'model' && !isKnown)) continue;
    const value = writtenValue(yamlKey, skill[skillKey]);
    if (value === undefined || isFromSkillFile(prsValue(skillKey))) continue;
    const isSame = isKnown && comparable(yamlKey, value) === comparable(yamlKey, written[yamlKey]);
    if (!isSame) changed[yamlKey] = value;
  }
  return changed;
}
