import {
  isNodeOfType,
  isTextContent,
  skillTools,
  TEXT_PARTS,
  valueNodeToValue,
} from '@promptscript/core';
import type { ObjectValueNode, SourceLocation, Value, ValueNode } from '@promptscript/core';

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

/** Where the text of a value is written, which can differ from the place of the value. */
export function writtenLoc(node: ValueNode): SourceLocation {
  return node.loc[TEXT_PARTS]?.[0]?.loc ?? node.loc;
}

/** The files in which the texts of a value are written, or the one of a value without parts. */
function textFiles(node: ValueNode): string[] {
  if (node.type === 'ScalarValueNode' && typeof node.value !== 'string') return [];
  const parts = partsOf(node);
  return parts.length > 0 ? parts.flatMap(textFiles) : [writtenLoc(node).file];
}

/** The values of a list or an object. */
export function partsOf(node: ValueNode): ValueNode[] {
  if (node.type === 'ObjectValueNode') return node.fields.map(({ value }) => value);
  if (node.type === 'ArrayValueNode') return node.elements.map(({ value }) => value);
  return [];
}

/**
 * Whether a skill file gave the whole value, and no `.prs` file wrote a part of it.
 * It can be the file of an import, which does not win over another skill file.
 */
export function isFromSkillFile(node: ValueNode | undefined): boolean {
  const files = node ? textFiles(node) : [];
  return files.length > 0 && files.every((file) => file.endsWith('.md'));
}

/** The names of the tools which phases gave to a skill. */
export interface PhaseTools {
  /** The ones of a skill without tools of its own. */
  readonly only: readonly string[];
  readonly all: readonly string[];
}

/** Whether a phase gave a tool. A `.prs` file can also have one with the same name. */
function isPhaseTool(tool: ValueNode, { only, all }: PhaseTools): boolean {
  const name = String(valueNodeToValue(tool));
  return only.includes(name) || (all.includes(name) && isFromSkillFile(tool));
}

/**
 * The tools of the phases of a skill, or undefined when a `.prs` file gives the skill tools of
 * its own. An entry which only repeats the tools of phases next to the ones of a skill file does
 * not.
 */
export function phaseToolsOf(
  tools: ValueNode | undefined,
  { only, all }: PhaseTools
): string[] | undefined {
  const parts = tools ? partsOf(tools) : [];
  const phases = new Set(parts.some(isFromSkillFile) ? all : only);
  const names = parts.map((tool) => ({ tool, name: String(valueNodeToValue(tool)) }));
  if (names.some(({ tool, name }) => !phases.has(name) && !isFromSkillFile(tool))) return undefined;
  return names.filter(({ name }) => phases.has(name)).map(({ name }) => name);
}

/** The parts of a value which `isKept` takes, or undefined when it takes none. */
function keptParts(node: ValueNode, isKept: (part: ValueNode) => boolean): ValueNode | undefined {
  const parts = partsOf(node);
  if (parts.length === 0) return isKept(node) ? node : undefined;
  if (parts.every(isKept)) return node;
  if (!parts.some(isKept)) return undefined;
  if (node.type === 'ArrayValueNode') {
    return { ...node, elements: node.elements.filter(({ value }) => isKept(value)) };
  }
  return node.type === 'ObjectValueNode'
    ? { ...node, fields: node.fields.filter(({ value }) => isKept(value)) }
    : node;
}

/** The `SKILL.md` which a skill has. */
export interface NativeFile {
  readonly file: string;
  /** Whether the file is one of the project itself. */
  readonly isOwnFile: boolean;
  readonly phaseTools: PhaseTools;
}

/**
 * The fields of a skill without what skill files gave, for a skill which has the given `SKILL.md`.
 * Of a merged list or object, the parts of the `.prs` files stay, and so do the tools of phases.
 * What the file itself gave stays when an import brought that file.
 *
 * @returns The changed fields. One without a value is not a field of the skill any more.
 */
export function fieldsWithoutSkillFiles(
  skill: ObjectValueNode,
  native: NativeFile,
  isSealed: (key: string) => boolean
): Map<string, ValueNode | undefined> {
  const changed = new Map<string, ValueNode | undefined>();
  const isKept = (part: ValueNode): boolean => !isFromSkillFile(part);
  const isOfFile = (part: ValueNode): boolean => textFiles(part).includes(native.file);
  const isComposed = skill.fields.some(({ name }) => name === '__composedFrom');
  for (const { name, value } of skill.fields) {
    if (!PRS_FIELDS.has(name) || isSealed(name)) continue;
    const hasPhases = isComposed && name === 'allowedTools';
    const kept = keptParts(
      value,
      (part) =>
        isKept(part) ||
        (!native.isOwnFile && isOfFile(part)) ||
        (hasPhases && isPhaseTool(part, native.phaseTools))
    );
    if (kept !== value) changed.set(name, kept);
  }
  return changed;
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

/** Whether a value says the same as the one of SKILL.md. A quoted boolean there is only a text. */
function isSameValue(yamlKey: string, value: unknown, written: unknown): boolean {
  if (typeof value === 'boolean') return value === written;
  return comparable(yamlKey, value) === comparable(yamlKey, written);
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
    const isSame = isKnown && isSameValue(yamlKey, value, written[yamlKey]);
    if (!isSame) changed[yamlKey] = value;
  }
  return changed;
}
