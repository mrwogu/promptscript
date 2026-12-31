import {
  frontmatterValue,
  isNodeOfType,
  isTextContent,
  SKILL_APPEND_PROPERTIES,
  SKILL_MERGE_PROPERTIES,
  SKILL_REPLACE_PROPERTY_NAMES,
  skillTools,
  TEXT_PARTS,
} from '@promptscript/core';
import type { SourceLocation, Value, ValueNode } from '@promptscript/core';
import { readTargetList } from './markdown-frontmatter.js';

/** The fields of a skill in a `.prs` file, with their names in the frontmatter of `SKILL.md`. */
export const PRS_FIELDS: ReadonlyMap<string, string> = new Map([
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
  ['onlyFor', 'only-for'],
]);

const SKILL_KEYS: ReadonlyMap<string, string> = new Map(
  [...PRS_FIELDS].map(([skillKey, yamlKey]) => [yamlKey, skillKey])
);

/**
 * Every field of a skill which a project can change: the ones an `@extend` or `@override`
 * writes, and the ones which go into the frontmatter.
 *
 * @internal
 */
export const SKILL_FIELD_NAMES: readonly string[] = [
  ...new Set([
    ...SKILL_REPLACE_PROPERTY_NAMES,
    ...SKILL_APPEND_PROPERTIES,
    ...SKILL_MERGE_PROPERTIES,
    ...PRS_FIELDS.keys(),
  ]),
];

/** The frontmatter key of a field of a skill. */
export function yamlKeyOf(skillKey: string): string {
  return PRS_FIELDS.get(skillKey) ?? skillKey;
}

/** Whether two values of a field say something else. */
export function isOtherValue(
  yamlKey: string,
  before: Value | undefined,
  after: Value | undefined
): boolean {
  const [was, is] = [before, after].map((value) => writtenValue(yamlKey, value));
  if (was === undefined || is === undefined) return was !== is;
  return comparable(yamlKey, was) !== comparable(yamlKey, is);
}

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

/** Where the text of a value is written, which can differ from the place of the value. */
export function writtenLoc(node: ValueNode): SourceLocation {
  return node.loc[TEXT_PARTS]?.[0]?.loc ?? node.loc;
}

/** The value which the frontmatter gets, or undefined for a field without a value. */
function writtenValue(yamlKey: string, value: Value | undefined): unknown {
  if (yamlKey === 'allowed-tools') return skillTools(value);
  const plain = frontmatterValue(value);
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
  if (yamlKey === 'only-for') {
    const names = new Set(readTargetList({ [yamlKey]: value }));
    return JSON.stringify([...names].sort((first, second) => first.localeCompare(second)));
  }
  if (isRecord(value)) {
    const entries = Object.entries(value).map(([key, item]) => [key, comparable('', item)]);
    entries.sort(([first], [second]) => first!.localeCompare(second!));
    return JSON.stringify(entries);
  }
  return typeof value === 'string' ? value.trim() : JSON.stringify(value);
}

/** Whether a value says the same as the one of SKILL.md. A quoted boolean there is only a text. */
function isSameValue(yamlKey: string, value: unknown, written: unknown): boolean {
  if (typeof value === 'boolean') return value === written;
  return comparable(yamlKey, value) === comparable(yamlKey, written);
}

/** What decides which fields of a skill a `.prs` file wrote. */
export interface PrsFieldSource {
  /** Whether the value is still the one of the skill file. */
  isOfFile: (key: string) => boolean;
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
  { isOfFile, params }: PrsFieldSource
): Record<string, unknown> {
  const changed: Record<string, unknown> = {};
  for (const [skillKey, yamlKey] of PRS_FIELDS) {
    const isKnown = Object.hasOwn(written, yamlKey);
    if (params.includes(skillKey) || (yamlKey === 'model' && !isKnown)) continue;
    const value = writtenValue(yamlKey, skill[skillKey]);
    if (value === undefined || isOfFile(skillKey)) continue;
    const isSame = isKnown && isSameValue(yamlKey, value, written[yamlKey]);
    if (!isSame) changed[yamlKey] = value;
  }
  return changed;
}
