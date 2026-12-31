import { skillListItems } from './skill-extend.js';
import { withoutInternalSkillKeys } from './skill-internal-keys.js';
import type { Logger } from './logger.js';
import type {
  Block,
  BlockBody,
  BlockContent,
  BlockReplacement,
  FieldEntry,
  ObjectContent,
  OverrideBlock,
  OverrideReplacement,
  Program,
  SourceLocation,
  Value,
  ValueNode,
} from './types/index.js';
import {
  blockBodyToContent,
  blockContentToBody,
  createBlockBody,
  createValueNode,
  isMixedContentNode,
  listContentOverList,
  reconcileBlockBody,
  valueNodeToValue,
} from './canonical-ast.js';
import { ResolveError } from './errors/index.js';
import { withDroppedTargetLists } from './only-for.js';
import { deepClone } from './utils/index.js';
import { resolveAgentTargetPath } from './agent-names.js';
import { isFixedNodeField } from './utils/merge.js';
import { isNodeOfType } from './utils/content-nodes.js';
import { textField } from './utils/text-field.js';
import { stepIntoValue } from './value-fields.js';

/** @internal Used by the resolver for @override. */
export const SKILL_REPLACE_PROPERTY_NAMES = [
  'content',
  'description',
  'trigger',
  'userInvocable',
  'allowedTools',
  'disableModelInvocation',
  'context',
  'agent',
  'license',
  'onlyFor',
] as const;

const SKILL_REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

/** The fields which no list in `sealed` can name, and which `sealed: true` seals too. */
const FULL_SEAL_NAMES = ['metadata', 'compatibility', 'model', 'argumentHint'];

/** The frontmatter keys which `sealed: true` leaves open. */
const KEYS_OPEN_UNDER_SEAL = new Set([
  'name',
  'references',
  'requires',
  'scripts',
  'params',
  'inputs',
  'outputs',
  'examples',
]);

/** The value as a text which does not depend on the order of keys. */
function stableText(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableText).join()}]`;
  if (!isRecord(value)) return JSON.stringify(value ?? null);
  if (value['type'] === 'TextContent') return stableText(value['value']);
  const entries = Object.keys(value)
    .sort((left, right) => left.localeCompare(right))
    .map((key) => `${JSON.stringify(key)}:${stableText(value[key])}`);
  return `{${entries.join()}}`;
}

/**
 * The fields of a skill which no list can name, by their frontmatter key.
 *
 * @internal Shared with the resolver.
 */
export function otherFields(skill: Record<string, Value>): Record<string, unknown> {
  return Object.fromEntries(
    FULL_SEAL_NAMES.filter((property) => skill[property] !== undefined).map((property) => [
      property === 'argumentHint' ? 'argument-hint' : property,
      skill[property],
    ])
  );
}

/**
 * The keys which `sealed: true` seals and no list can name, such as `hooks`, and which differ
 * between two states of a skill.
 *
 * @param before - The value of each frontmatter key, as the output had it
 * @param after - The value of each frontmatter key, as the output has it
 *
 * @internal Shared with the resolver.
 */
export function changedOtherKeys(
  before: Record<string, unknown>,
  after: Record<string, unknown>
): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((name) => {
    const property = name.replaceAll(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
    if (KEYS_OPEN_UNDER_SEAL.has(name) || SKILL_REPLACE_PROPERTIES.has(property)) return false;
    return stableText(before[name]) !== stableText(after[name]);
  });
}

const DEFAULT_IMPORT_MARKER_PREFIX = '__import__';

function isRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSourceLocation(value: unknown): value is SourceLocation {
  return (
    isRecord(value) &&
    typeof value['file'] === 'string' &&
    typeof value['line'] === 'number' &&
    typeof value['column'] === 'number'
  );
}

function isObjectContent(value: unknown): value is ObjectContent {
  return (
    isRecord(value) &&
    value['type'] === 'ObjectContent' &&
    isRecord(value['properties']) &&
    isSourceLocation(value['loc'])
  );
}

function getRecord(value: Value | undefined): Record<string, Value> | undefined {
  if (!isRecord(value)) return undefined;
  return isObjectContent(value) ? value.properties : value;
}

function getProperties(content: BlockContent): Record<string, Value> | undefined {
  if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
    return content.properties;
  }
  return undefined;
}

/**
 * The names which `sealed` of a skill lists. One name does not need a list.
 *
 * @internal
 */
export function sealedNames(value: Value | undefined): string[] {
  const name = textField(value);
  return name === undefined ? (skillListItems(value) ?? []) : [name];
}

/**
 * The properties which `sealed` of a skill protects. Only a property with a replace strategy can
 * be sealed, any other name has no effect.
 *
 * @internal Shared by the resolvers.
 */
export function sealedProperties(value: Value | undefined): Set<string> {
  if (value === true) return new Set(SKILL_REPLACE_PROPERTIES);
  return new Set(sealedNames(value).filter((name) => SKILL_REPLACE_PROPERTIES.has(name)));
}

/** The names in `sealed` whose parameter has no value yet, so any property can be meant. */
function openSealNames(value: Value | undefined): string[] {
  return sealedNames(value).filter((name) => name.includes('{{'));
}

/**
 * Stop an `@extend` which changes a sealed property of a skill.
 *
 * @throws ResolveError when the property is sealed, or can be sealed by a name without a value
 * @internal Shared by the resolvers.
 */
export function assertNotSealed(
  sealed: Value | undefined,
  property: string,
  location: SourceLocation
): void {
  const isFull = sealed === true && FULL_SEAL_NAMES.includes(property);
  if (!SKILL_REPLACE_PROPERTIES.has(property) && !isFull) return;
  if (isFull || sealedProperties(sealed).has(property)) {
    throw new ResolveError(
      `Cannot override sealed property '${property}' on skill (sealed by base definition)`,
      location
    );
  }
  const [open] = openSealNames(sealed);
  if (open !== undefined) {
    throw new ResolveError(openSealMessage('override', property, 'skill', open), location);
  }
}

function openSealMessage(verb: string, property: string, skill: string, name: string): string {
  return `Cannot ${verb} property '${property}' on ${skill} because the name '${name}' in 'sealed' has no value yet. Pass a value for its parameter.`;
}

function replacementToBlockContent(
  replacement: OverrideReplacement,
  location: SourceLocation,
  targetPath: string
): BlockContent {
  if (replacement.type === 'BlockReplacement') {
    return blockBodyToContent(replacement.body);
  }

  const node = replacement.value;
  const value = valueNodeToValue(node);
  switch (node.type) {
    case 'ArrayValueNode':
      return {
        type: 'ArrayContent',
        elements: deepClone(value as Value[]),
        loc: deepClone(location),
      };
    case 'ScalarValueNode':
      if (typeof node.value === 'string') {
        return {
          type: 'TextContent',
          value: node.value,
          loc: deepClone(location),
        };
      }
      break;
    case 'TextValueNode':
      return {
        type: 'TextContent',
        value: node.value,
        loc: deepClone(node.loc),
      };
    case 'ObjectValueNode':
      return {
        type: 'ObjectContent',
        properties: deepClone(value as Record<string, Value>),
        loc: deepClone(location),
      };
  }

  const observed = value === null ? 'null' : typeof value;
  throw new ResolveError(
    `Cannot replace block "@${targetPath}" with ${observed} content. ` +
      'Use text, an object, an array, or a regular block body.',
    location
  );
}

function replacementToValue(
  replacement: OverrideReplacement,
  location: SourceLocation,
  targetPath: string
): Value {
  if (replacement.type === 'ValueReplacement') {
    return deepClone(valueNodeToValue(replacement.value));
  }

  const content = blockBodyToContent(replacement.body);
  if (content.type === 'TextContent') return deepClone(content);
  if (content.type === 'ArrayContent') return deepClone(content.elements);
  if (
    content.type === 'ObjectContent' &&
    !content.listItems?.length &&
    !content.inlineUses?.length
  ) {
    return deepClone(content.properties);
  }

  throw new ResolveError(
    `Cannot replace nested target "${targetPath}" with mixed block content. ` +
      'Use one standalone text, object, array, number, boolean, or null value.',
    location
  );
}

function valueReplacementToBlockBody(
  replacement: OverrideReplacement,
  content: BlockContent
): BlockBody {
  if (replacement.type === 'BlockReplacement') {
    return deepClone(replacement.body);
  }

  const node = replacement.value;
  if (node.type === 'ArrayValueNode') {
    return createBlockBody(
      node.elements.map((element) => ({
        type: 'ListEntry',
        value: deepClone(element.value),
        loc: deepClone(element.loc),
      })),
      node.loc,
      { projection: 'ArrayContent' }
    );
  }
  if (node.type === 'ObjectValueNode') {
    return createBlockBody(
      node.fields.map((field) => ({ ...deepClone(field), type: 'FieldEntry' })),
      node.loc,
      { projection: 'ObjectContent' }
    );
  }
  if (
    (node.type === 'ScalarValueNode' || node.type === 'TextValueNode') &&
    typeof node.value === 'string'
  ) {
    return createBlockBody(
      [{ type: 'TextEntry', text: node.value, loc: deepClone(node.loc) }],
      node.loc,
      { projection: 'TextContent' }
    );
  }
  /* v8 ignore next -- root replacement validation rejects this fallback */
  return blockContentToBody(content);
}

function replaceValueNodeAtPath(
  node: ValueNode,
  path: readonly string[],
  replacement: ValueNode
): ValueNode {
  if (path.length === 0) return deepClone(replacement);
  if (node.type !== 'ObjectValueNode') return deepClone(node);

  const segment = path[0]!;
  // The fields of a value with a text are below `properties`. Its text has the new text already.
  if (isMixedContentNode(node)) {
    const fields = node.fields.map((field) =>
      field.name === 'properties'
        ? { ...deepClone(field), value: replaceValueNodeAtPath(field.value, path, replacement) }
        : deepClone(field)
    );
    return { ...deepClone(node), fields };
  }
  let targetIndex = -1;
  for (const [index, field] of node.fields.entries()) {
    if (field.name === segment) targetIndex = index;
  }
  if (targetIndex < 0) return deepClone(node);

  return {
    ...deepClone(node),
    fields: node.fields.map((field, index) =>
      index === targetIndex
        ? {
            ...deepClone(field),
            value: replaceValueNodeAtPath(field.value, path.slice(1), replacement),
            loc: deepClone(path.length === 1 ? replacement.loc : field.loc),
          }
        : deepClone(field)
    ),
  };
}

/** The dash entries of a block without a field `items` are this field. This puts the new ones there. */
function withRootEntries(
  body: BlockBody,
  path: readonly string[],
  replacement: OverrideReplacement
): BlockBody {
  if (path.length !== 1 || path[0] !== 'items') return body;
  if (replacement.type !== 'ValueReplacement' || replacement.value.type !== 'ArrayValueNode') {
    return body;
  }
  const { elements } = replacement.value;
  const first = body.entries.findIndex((entry) => entry.type === 'ListEntry');
  const hasOwnField = body.entries.some(
    (entry) => entry.type === 'FieldEntry' && entry.name === 'items'
  );
  if (first < 0 || hasOwnField || elements.length === 0) return body;

  return createBlockBody(
    [
      ...body.entries.slice(0, first),
      ...elements.map(({ value, loc }) => ({ type: 'ListEntry' as const, value, loc })),
      ...body.entries.slice(first).filter((entry) => entry.type !== 'ListEntry'),
    ],
    body.loc,
    {
      projection: body.legacyProjection,
      ...(body.legacyText ? { text: body.legacyText } : {}),
    }
  );
}

function replaceCanonicalBodyAtPath(
  block: Block,
  content: BlockContent,
  path: readonly string[],
  replacement: OverrideReplacement
): BlockBody {
  const base = withRootEntries(
    block.canonicalBody ?? blockContentToBody(block.content),
    path,
    replacement
  );
  const reconciled = reconcileBlockBody(base, content);
  const root = path[0];
  if (!root) return reconciled;

  let targetIndex = -1;
  for (const [index, entry] of reconciled.entries.entries()) {
    if (entry.type === 'FieldEntry' && entry.name === root) targetIndex = index;
  }
  if (targetIndex < 0) return reconciled;

  const replacementNode =
    replacement.type === 'ValueReplacement'
      ? replacement.value
      : createValueNodeFromBlockReplacement(replacement);

  return createBlockBody(
    reconciled.entries.map((entry, index) =>
      index === targetIndex && entry.type === 'FieldEntry'
        ? ({
            ...deepClone(entry),
            value: replaceValueNodeAtPath(entry.value, path.slice(1), replacementNode),
          } satisfies FieldEntry)
        : deepClone(entry)
    ),
    reconciled.loc,
    {
      ...(reconciled.legacyProjection ? { projection: reconciled.legacyProjection } : {}),
      ...(reconciled.legacyText ? { text: reconciled.legacyText } : {}),
    }
  );
}

function createValueNodeFromBlockReplacement(replacement: BlockReplacement): ValueNode {
  const content = blockBodyToContent(replacement.body);
  const value = replacementToValue(replacement, replacement.loc, '@override');
  const fallback = createValueNode(value, replacement.loc);
  if (content.type === 'TextContent') {
    const text = replacement.body.entries.find((entry) => entry.type === 'TextEntry');
    return createValueNode(value, text?.loc ?? replacement.loc);
  }
  if (fallback.type === 'ArrayValueNode') {
    const entries = replacement.body.entries.filter((entry) => entry.type === 'ListEntry');
    return {
      ...fallback,
      elements: fallback.elements.map((element, index) => {
        const entry = entries[index];
        return entry
          ? {
              type: 'ArrayElementNode',
              value: deepClone(entry.value),
              loc: deepClone(entry.loc),
            }
          : element;
      }),
    };
  }
  if (fallback.type === 'ObjectValueNode') {
    const entries = new Map(
      replacement.body.entries
        .filter((entry): entry is FieldEntry => entry.type === 'FieldEntry')
        .map((entry) => [entry.name, entry])
    );
    return {
      ...fallback,
      fields: fallback.fields.map((field) => {
        const entry = entries.get(field.name);
        return entry ? { ...deepClone(entry), type: 'ObjectFieldNode' } : field;
      }),
    };
  }
  /* v8 ignore next -- block replacements project to text, arrays, or objects */
  return fallback;
}

/** Dash entries which replace a nested list are the new list, as if written in brackets. */
function listReplacementOverList(
  base: BlockContent,
  path: readonly string[],
  replacement: OverrideReplacement
): OverrideReplacement {
  if (path.length === 0 || replacement.type === 'ValueReplacement') return replacement;

  const { body, loc } = replacement;
  if (!listContentOverList(body, base, path, loc)) return replacement;

  const elements = body.entries
    .filter((entry) => entry.type === 'ListEntry')
    .map((entry) => ({ type: 'ArrayElementNode' as const, value: entry.value, loc: entry.loc }));
  return { type: 'ValueReplacement', value: { type: 'ArrayValueNode', elements, loc }, loc };
}

function missingPathError(
  targetPath: string,
  segment: string,
  location: SourceLocation
): ResolveError {
  return new ResolveError(
    `@override target "${targetPath}" does not exist at segment "${segment}". ` +
      'Declare or import the complete target before replacing it.',
    location
  );
}

function replaceNestedValue(
  current: Value,
  path: readonly string[],
  replacement: Value,
  targetPath: string,
  location: SourceLocation
): Value {
  if (path.length === 0) return deepClone(replacement);

  const segment = path[0]!;
  if (!isRecord(current)) {
    throw new ResolveError(
      `Cannot traverse @override target "${targetPath}" through non-object segment "${segment}".`,
      location
    );
  }
  const step = stepIntoValue(current, segment, location);
  if (step.existing === undefined && isFixedNodeField(current, segment)) {
    throw new ResolveError(
      `@override target "${targetPath}" cannot be changed at segment "${segment}". ` +
        'The type and the location of this value are fixed.',
      location
    );
  }
  if (step.existing === undefined) throw missingPathError(targetPath, segment, location);

  return step.write(
    replaceNestedValue(step.existing, path.slice(1), replacement, targetPath, location)
  );
}

function assertSealedSkillReplacement(
  content: BlockContent,
  path: readonly string[],
  replacement: OverrideReplacement,
  targetPath: string,
  location: SourceLocation
): void {
  const skills = getProperties(content);
  if (!skills) return;

  if (path.length === 0) {
    const candidate = getProperties(replacementToBlockContent(replacement, location, targetPath));
    if (!candidate) {
      throw new ResolveError(
        'Cannot replace @skills with non-object content because sealed skill properties must remain enforceable.',
        location
      );
    }
    for (const [skillName, skillValue] of Object.entries(skills)) {
      const skill = getRecord(skillValue);
      if (!skill) continue;
      const sealed = sealedProperties(skill['sealed']);
      const candidateSkill = getRecord(candidate[skillName]);
      if (!candidateSkill) {
        if (sealed.size === 0) continue;
        throw new ResolveError(
          `Cannot remove skill "${skillName}" because it contains sealed properties.`,
          location
        );
      }
      assertSealedValues(skillName, skill, candidateSkill, sealed, location);
    }
    for (const [skillName, skillValue] of Object.entries(candidate)) {
      if (Object.hasOwn(skills, skillName)) continue;
      const skill = getRecord(skillValue);
      if (skill && skill['sealed'] !== undefined) {
        throw new ResolveError(
          `Cannot add protected property 'sealed' through @override on skill "${skillName}"`,
          location
        );
      }
    }
    return;
  }

  const skillName = path[0]!;
  const existingSkill = getRecord(skills[skillName]);
  if (!existingSkill) return;
  const sealed = sealedProperties(existingSkill['sealed']);

  if (path.length === 1) {
    const candidateSkill = getRecord(replacementToValue(replacement, location, targetPath));
    if (!candidateSkill) {
      throw new ResolveError(
        `Cannot replace skill "${skillName}" with non-object content because sealed properties must remain enforceable.`,
        location
      );
    }
    assertSealedValues(skillName, existingSkill, candidateSkill, sealed, location);
    return;
  }

  const propertyName = path[1]!;
  if (propertyName === 'sealed') {
    throw new ResolveError("Cannot override protected property 'sealed' on skill", location);
  }
  if (sealed.has(propertyName)) {
    throw new ResolveError(
      `Cannot override sealed property '${propertyName}' on skill "${skillName}"`,
      location
    );
  }
}

function assertSealedValues(
  skillName: string,
  existing: Record<string, Value>,
  candidate: Record<string, Value>,
  sealed: ReadonlySet<string>,
  location: SourceLocation
): void {
  if (!semanticValuesEqual(candidate['sealed'], existing['sealed'], location)) {
    throw new ResolveError(
      `Cannot change protected property 'sealed' on skill "${skillName}"`,
      location
    );
  }
  for (const propertyName of sealed) {
    if (!semanticValuesEqual(candidate[propertyName], existing[propertyName], location)) {
      throw new ResolveError(
        `Cannot change sealed property '${propertyName}' on skill "${skillName}"`,
        location
      );
    }
  }
}

/** What a change of one skill does against the seal of the inherited skill. */
function sealedMergeMessages(
  name: string,
  inherited: Value,
  merged: Value | undefined,
  location: SourceLocation
): string[] {
  const skill = getRecord(inherited);
  const sealed = sealedProperties(skill?.['sealed']);
  const open = openSealNames(skill?.['sealed']);
  if (!skill || sealed.size + open.length === 0) return [];
  if (merged === undefined) {
    return [`Cannot remove skill "${name}" because it contains sealed properties.`];
  }
  const result = getRecord(merged);
  if (!result) {
    return [
      `Cannot replace skill "${name}" with non-object content because sealed properties must remain enforceable.`,
    ];
  }
  const remaining = new Set([
    ...sealedProperties(result['sealed']),
    ...openSealNames(result['sealed']),
  ]);
  const isWeaker =
    result['sealed'] !== true && [...sealed, ...open].some((name) => !remaining.has(name));
  const changed = SKILL_REPLACE_PROPERTY_NAMES.filter(
    (property) => !semanticValuesEqual(result[property], skill[property], location)
  );
  const [openName] = open;
  const unsure =
    openName === undefined
      ? []
      : changed
          .filter((property) => !sealed.has(property))
          .map((property) => openSealMessage('change', property, `skill "${name}"`, openName));
  return [
    ...(isWeaker ? [`Cannot change protected property 'sealed' on skill "${name}"`] : []),
    ...changed
      .filter((property) => sealed.has(property))
      .map((property) => `Cannot change sealed property '${property}' on skill "${name}"`),
    ...unsure,
  ];
}

/**
 * The errors for a `SKILL.md` which changes a sealed property of a skill written elsewhere.
 *
 * @internal Used by the resolver.
 */
export function findSealedFileErrors(
  name: string,
  skill: Record<string, Value>,
  fromFile: Record<string, Value>,
  file: string,
  sealedIn: string,
  params: readonly string[] = []
): ResolveError[] {
  const location = { file, line: 1, column: 1 };
  const variables = params.map((param) => `{{${param}}}`).join(', ');
  return sealedMergeMessages(name, skill, fromFile, location).map((message) => {
    // The printed text has the values, so writing it back would be refused again
    const keep =
      variables && message.includes("'content'")
        ? ` The sealed text has params, so keep ${variables} and the \`params\` there.`
        : '';
    const where = sealedIn ? ` It is sealed in ${sealedIn}.` : '';
    return new ResolveError(
      `${message}.${where} Write the sealed value in this SKILL.md, or remove the file.${keep}`,
      location
    );
  });
}

/**
 * A local block or operation, which an error is placed at.
 *
 * @internal Shared by the resolvers.
 */
export interface SkillsSource {
  readonly loc: SourceLocation;
  readonly canonicalBody?: BlockBody;
}

function skillsBlock(blocks: readonly Block[]): Block | undefined {
  return blocks.find((block) => block.name === 'skills');
}

function skillsOf(blocks: readonly Block[]): Record<string, Value> {
  const block = skillsBlock(blocks);
  return (block && getProperties(block.content)) ?? {};
}

/**
 * The errors for a local block or operation which changes a sealed property of a skill that was
 * there before, by a merge of a skill of the same name or by the phases of an inline `@use`. It can
 * repeat a sealed value and can seal more properties.
 *
 * @param before - Blocks with the sealed skills
 * @param after - Blocks after the merge and the composition
 * @param local - The local blocks, or the operation
 * @param keysOf - Reads the frontmatter of a skill file, which core cannot parse
 *
 * @internal Shared by the resolvers.
 */
export function findSealedMergeErrors(
  before: readonly Block[],
  after: readonly Block[],
  local: readonly Block[] | SkillsSource,
  keysOf: (skill: Record<string, Value>) => Record<string, unknown> = () => ({})
): ResolveError[] {
  const source = 'loc' in local ? local : skillsBlock(local);
  if (!source) return [];
  const result = skillsOf(after);

  return Object.entries(skillsOf(before)).flatMap(([name, skill]) => {
    const value = Object.hasOwn(result, name) ? result[name] : undefined;
    const location = skillLocation(source, name);
    const other =
      isRecord(skill) && skill['sealed'] === true && isRecord(value)
        ? // A field of a `.prs` file goes into the output instead of the one of the skill file
          changedOtherKeys(
            { ...keysOf(skill), ...otherFields(skill) },
            { ...keysOf(value), ...otherFields(value) }
          )
        : [];
    return [
      ...sealedMergeMessages(name, skill, value, location),
      ...other.map((key) => {
        const shown = key === 'argument-hint' ? 'argumentHint' : key;
        return `Cannot change '${shown}' on sealed skill "${name}" (sealed: true)`;
      }),
    ].map((message) => new ResolveError(message, location));
  });
}

/**
 * The skills of a merged program which do not come from the local blocks: the skills of the parent
 * as they were before the merge, and the imported skills, which no local skill has the name of.
 *
 * @internal Shared by the resolvers.
 */
export function inheritedSkills(
  parent: readonly Block[],
  local: readonly Block[],
  merged: readonly Block[]
): Block[] {
  const block = skillsBlock(merged) ?? skillsBlock(parent);
  if (!block) return [];
  const own = skillsOf(local);
  const imported = Object.entries(skillsOf(merged)).filter(([name]) => !Object.hasOwn(own, name));
  const properties = { ...Object.fromEntries(imported), ...skillsOf(parent) };
  return [{ ...block, content: { type: 'ObjectContent', properties, loc: block.loc } }];
}

/** Where the block names the skill. */
function skillLocation(source: SkillsSource, name: string): SourceLocation {
  const field = source.canonicalBody?.entries.find(
    (entry) => entry.type === 'FieldEntry' && entry.name === name
  );
  return field?.loc ?? source.loc;
}

/** Whether two values of a skill property mean the same: the notation of a text has no effect. */
function semanticValuesEqual(
  left: Value | undefined,
  right: Value | undefined,
  location: SourceLocation
): boolean {
  if (left === undefined || right === undefined) return left === right;
  return comparableValue(left, location) === comparableValue(right, location);
}

/** The value without the notation of its texts, and a list without the duplicates a merge removes. */
function comparableValue(value: Value, location: SourceLocation): string {
  const textOf = (item: Value): string =>
    JSON.stringify(withoutCanonicalLocations(createValueNode(plainText(item), location)));
  return Array.isArray(value) ? JSON.stringify([...new Set(value.map(textOf))]) : textOf(value);
}

/** A text block or a parameter as the text that it stands for. */
function plainText(value: Value): Value {
  if (isNodeOfType(value, 'TextContent')) return value.value;
  return isNodeOfType(value, 'TemplateExpression') ? `{{${value.name}}}` : value;
}

function withoutCanonicalLocations(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutCanonicalLocations);
  if (!isRecord(value)) return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => key !== 'loc')
      .map(([key, entry]) => [key, withoutCanonicalLocations(entry)])
  );
}

function replaceNestedContent(
  content: BlockContent,
  path: readonly string[],
  replacement: Value,
  targetPath: string,
  location: SourceLocation
): BlockContent {
  const segment = path[0];
  if ((content.type !== 'ObjectContent' && content.type !== 'MixedContent') || !segment) {
    throw new ResolveError(
      `Cannot traverse @override target "${targetPath}" because its root block is not object-shaped.`,
      location
    );
  }
  const properties = content.properties;
  if (!Object.hasOwn(properties, segment)) {
    throw missingPathError(targetPath, segment, location);
  }

  return {
    ...deepClone(content),
    properties: {
      ...deepClone(properties),
      [segment]: replaceNestedValue(
        deepClone(properties[segment]!),
        path.slice(1),
        replacement,
        targetPath,
        location
      ),
    },
  };
}

/** @internal Used by the resolver for @override. */
export interface ApplyOverrideOptions {
  readonly importMarkerPrefix?: string;
  /** Gets a warning for each key of a skill which an author cannot write */
  readonly logger?: Pick<Logger, 'warn'>;
}

/**
 * Atomically replace one existing block or nested value.
 *
 * @internal Used by the resolver for @override.
 */
export function applyOverride(
  ast: Program,
  statement: OverrideBlock,
  options: ApplyOverrideOptions = {}
): Program {
  let override = statement;
  const markerPrefix = options.importMarkerPrefix ?? DEFAULT_IMPORT_MARKER_PREFIX;
  const parts = override.targetPath.split('.');
  const root = parts[0]!;
  const marker = ast.blocks.find((block) => block.name === `${markerPrefix}${root}`);
  let targetName = marker && parts.length > 1 ? parts[1]! : root;
  let path = marker && parts.length > 1 ? parts.slice(2) : parts.slice(1);
  const agents = ast.blocks.find((block) => block.name === 'agents');
  const agentProperties =
    agents?.content.type === 'ObjectContent' || agents?.content.type === 'MixedContent'
      ? agents.content.properties
      : undefined;
  if (agentProperties) {
    const agentsIndex = marker ? 1 : parts[0] === 'agents' ? 0 : -1;
    const namespace = marker ? root : '';
    const agentPath =
      agentsIndex >= 0
        ? resolveAgentTargetPath(parts, agentsIndex, namespace, agentProperties)
        : !marker
          ? resolveAgentTargetPath(parts, -1, '', agentProperties)
          : undefined;
    if (agentPath) {
      targetName = 'agents';
      path = agentPath;
    }
  }
  const markerBlocks = marker ? getProperties(marker.content)?.['__blocks'] : undefined;
  if (marker && Array.isArray(markerBlocks) && !markerBlocks.some((name) => name === targetName)) {
    throw new ResolveError(
      `@override target "${override.targetPath}" is not exported by alias "${root}".`,
      override.loc
    );
  }
  const index = ast.blocks.findIndex((block) => block.name === targetName);

  if (index < 0) {
    throw new ResolveError(
      `@override target "${override.targetPath}" does not exist. ` +
        'Declare or import it before replacing it.',
      override.loc
    );
  }

  const target = ast.blocks[index]!;
  if (target.name === 'skills') {
    const cleaned = withoutInternalSkillKeys(statement, path, options.logger);
    if (!cleaned) return ast;
    override = cleaned;
    assertSealedSkillReplacement(
      target.content,
      path,
      override.replacement,
      override.targetPath,
      override.loc
    );
  }

  const replacement = listReplacementOverList(target.content, path, override.replacement);
  const content =
    path.length === 0
      ? replacementToBlockContent(replacement, override.loc, override.targetPath)
      : replaceNestedContent(
          target.content,
          path,
          replacementToValue(replacement, override.loc, override.targetPath),
          override.targetPath,
          override.loc
        );
  const replacementBlock: Block = {
    ...deepClone(target),
    content,
    canonicalBody:
      path.length === 0
        ? valueReplacementToBlockBody(replacement, content)
        : replaceCanonicalBodyAtPath(target, content, path, replacement),
  };

  const replaced = withDroppedTargetLists(target, replacementBlock);
  return {
    ...ast,
    blocks: [...ast.blocks.slice(0, index), replaced, ...ast.blocks.slice(index + 1)],
  };
}
