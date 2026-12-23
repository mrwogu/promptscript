import type {
  TextContent,
  Program,
  ExtendBlock,
  Block,
  SourceLocation,
  BlockContent,
  ObjectContent,
  MixedContent,
  ArrayContent,
  Value,
  Logger,
} from '@promptscript/core';
import {
  deepMerge,
  deepClone,
  isTextContent,
  isFixedNodeField,
  appendText,
  isSourceLocation,
  repositionNode,
  ResolveError,
  getSyntaxFeatureUsages,
  composeBlockBodies,
  moveSkillFileValues,
  prepareBlockContentForMerge,
  reconcileBlockBodyAtPath,
  SKILL_REPLACE_PROPERTY_NAMES,
  resolveAgentTargetPath,
  listContentAtPath,
} from '@promptscript/core';
import { IMPORT_MARKER_PREFIX, getOriginalBlockName } from './imports.js';

// ── Skill-aware merge strategy sets ──────────────────────────────────

/** Properties where the extension value replaces the base value. */
const SKILL_REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

/** Properties where array elements are appended (deduplicated), and examples by name. */
const SKILL_APPEND_PROPERTIES = new Set(['references', 'examples', 'requires', 'scripts']);

/** Properties where objects are shallow-merged (extension wins per key). */
const SKILL_MERGE_PROPERTIES = new Set(['params', 'inputs', 'outputs']);

/** Properties that are never overwritten by @extend (resolver-generated metadata). */
const SKILL_PRESERVE_PROPERTIES = new Set([
  'composedFrom',
  '__composedFrom',
  'sealed',
  '__layerTrace',
  '__baseSource',
  '__referenceSources',
]);

// ── AST-node type guards ─────────────────────────────────────────────

interface ArrayContentNode {
  readonly type: 'ArrayContent';
  elements: Value[];
  loc: { file: string; line: number; column: number };
}

interface ObjectContentNode {
  readonly type: 'ObjectContent';
  properties: Record<string, Value>;
  loc: { file: string; line: number; column: number };
}

function isArrayContent(v: unknown): v is ArrayContentNode {
  return (
    typeof v === 'object' && v !== null && (v as Record<string, unknown>)['type'] === 'ArrayContent'
  );
}

function isObjectContent(v: unknown): v is ObjectContentNode {
  return (
    typeof v === 'object' &&
    v !== null &&
    (v as Record<string, unknown>)['type'] === 'ObjectContent'
  );
}

/**
 * Normalize a path for comparison: strip leading ./, resolve ../, collapse //.
 */
export function normalizePath(path: string): string {
  if (path === '') return '';
  // Strip leading ./
  let result = path.replace(/^\.\//, '');
  // Collapse duplicate slashes
  result = result.replace(/\/\/+/g, '/');
  // Resolve ../ segments
  const parts = result.split('/');
  const resolved: string[] = [];
  for (const part of parts) {
    if (part === '..') {
      resolved.pop();
    } else if (part !== '.') {
      resolved.push(part);
    }
  }
  return resolved.join('/');
}

/**
 * Extract string elements from a value that may be a plain array or ArrayContent node.
 * Returns null if the value is neither.
 */
function extractElements(val: unknown): string[] | null {
  if (Array.isArray(val)) {
    return val.filter((el): el is string => typeof el === 'string');
  }
  if (isArrayContent(val)) {
    return val.elements.filter((el): el is string => typeof el === 'string');
  }
  return null;
}

/**
 * Resolve the `sealed` property value into a set of enforceable property names.
 * Only replace-strategy property names are enforceable; others are silently ignored.
 */
function resolveSealedKeys(val: unknown): Set<string> {
  if (val === true) {
    return new Set(SKILL_REPLACE_PROPERTIES);
  }
  let names: string[];
  if (Array.isArray(val)) {
    names = val.filter((el): el is string => typeof el === 'string');
  } else if (isArrayContent(val)) {
    names = val.elements.filter((el): el is string => typeof el === 'string');
  } else {
    return new Set();
  }
  return new Set(names.filter((n) => SKILL_REPLACE_PROPERTIES.has(n)));
}

/**
 * Apply all @extend blocks to resolve extensions.
 *
 * @param ast - Program AST with @extend blocks
 * @returns Program with extensions applied and import markers removed
 */
export function applyExtends(ast: Program, logger?: Logger): Program {
  let blocks = [...ast.blocks];

  // Apply each extension
  for (const ext of ast.extends) {
    blocks = applyExtend(blocks, ext, logger);
  }

  // Remove import markers
  blocks = blocks.filter((b) => !b.name.startsWith(IMPORT_MARKER_PREFIX));

  return {
    ...ast,
    blocks,
    extends: [],
    syntaxFeatures: getSyntaxFeatureUsages(ast),
  };
}

/**
 * Apply a single @extend block.
 */
export function applyExtend(blocks: Block[], ext: ExtendBlock, logger?: Logger): Block[] {
  const pathParts = ext.targetPath.split('.');
  const rootName = pathParts[0] ?? '';

  // Check if it's an import reference (alias.block)
  let targetName = rootName;
  let deepPath = pathParts.slice(1);

  // Check for aliased import reference. When `@use ./x as alias` is used,
  // `resolveUses` merges source.blocks into the un-aliased namespace AND
  // stores aliased copies under `__import__alias.<name>`. The aliased copies
  // are stripped at the end of `applyExtends`, so modifying them would lose
  // the override. Resolve the alias to the un-aliased block name instead so
  // the @extend mutates the surviving block.
  const importMarker = blocks.find((b) => b.name === `${IMPORT_MARKER_PREFIX}${rootName}`);
  if (importMarker && pathParts.length > 1) {
    targetName = pathParts[1] ?? rootName;
    deepPath = pathParts.slice(2);
  }

  const agentsBlock = blocks.find((block) => block.name === 'agents');
  const agentProperties =
    agentsBlock?.content.type === 'ObjectContent' || agentsBlock?.content.type === 'MixedContent'
      ? agentsBlock.content.properties
      : undefined;
  const agentsIndex = importMarker ? 1 : pathParts[0] === 'agents' ? 0 : -1;
  const namespace = importMarker ? rootName : '';
  const agentPath =
    agentProperties && (targetName === 'agents' || !importMarker)
      ? resolveAgentTargetPath(pathParts, agentsIndex, namespace, agentProperties)
      : undefined;
  if (agentPath) {
    targetName = 'agents';
    deepPath = agentPath;
  }

  const resolvedBlockName = targetName ? (getOriginalBlockName(targetName) ?? targetName) : '';
  const skillContext = resolvedBlockName === 'skills';
  const replacementKeys = new Set(ext.replacements?.map((modifier) => modifier.property) ?? []);

  if (skillContext && replacementKeys.size > 0) {
    throw new ResolveError(
      'The ! replace modifier is only supported for regular block fields and cannot target @skills. Remove ! and use the documented skill-specific merge and sealed property semantics.',
      ext.replacements?.[0]?.loc ?? ext.loc
    );
  }

  if (skillContext && deepPath.length <= 1 && ext.content.type !== 'ObjectContent') {
    throw new ResolveError(
      'Skill extensions must use named object fields so skill-specific merge and sealed property semantics can be enforced.',
      ext.loc
    );
  }

  const idx = blocks.findIndex((b) => b.name === targetName);
  if (idx === -1) {
    logger?.warn(
      `@extend target "${ext.targetPath}" not found — overlay will be ignored. ` +
        `If the base skill was removed or renamed, update or remove this @extend block.`
    );
    return blocks;
  }

  const target = blocks[idx];
  if (!target) {
    return blocks;
  }

  if (skillContext) {
    assertSkillPathCanExtend(target.content, deepPath, ext);
  }

  const merged = mergeExtension(target, deepPath, ext, replacementKeys, skillContext, logger);

  return [...blocks.slice(0, idx), merged, ...blocks.slice(idx + 1)];
}

function assertSkillPathCanExtend(content: BlockContent, path: string[], ext: ExtendBlock): void {
  const skillName = path[0];
  const propertyName = path[1];
  if (!skillName || !propertyName) {
    return;
  }

  if (propertyName === 'sealed') {
    throw new ResolveError("Cannot override protected property 'sealed' on skill", ext.loc);
  }

  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') {
    return;
  }

  const skill = content.properties[skillName];
  if (!isSkillRecordCandidate(skill)) {
    return;
  }

  const properties = isObjectContent(skill) ? skill.properties : skill;
  if (resolveSealedKeys(properties['sealed']).has(propertyName)) {
    throw new ResolveError(
      `Cannot override sealed property '${propertyName}' on skill (sealed by base definition)`,
      ext.loc
    );
  }
}

/**
 * Merge extension content into a block.
 */
function mergeExtension(
  block: Block,
  path: string[],
  ext: ExtendBlock,
  replacementKeys: ReadonlySet<string>,
  skillContext: boolean,
  logger?: Logger
): Block {
  if (path.length === 0) {
    const baseContent = prepareBlockContentForMerge(block.canonicalBody, block.content);
    const extensionContent = prepareBlockContentForMerge(ext.canonicalBody, ext.content);
    const content = skillContext
      ? mergeSkillsBlockContent(baseContent, extensionContent, logger)
      : mergeContent(baseContent, extensionContent, replacementKeys);
    const composed = composeBlockBodies(
      block.canonicalBody,
      ext.canonicalBody,
      baseContent,
      extensionContent,
      content,
      block.name
    );
    const extended =
      extensionContent.type === 'ObjectContent' ? Object.keys(extensionContent.properties) : [];
    return {
      ...block,
      content,
      canonicalBody: skillContext ? moveSkillFileValues(composed, new Set(extended)) : composed,
    };
  }

  return mergeExtensionAtPath(block, path, ext, replacementKeys, skillContext, logger);
}

/** Merge the content of an `@extend` with a path into the value at that path. */
function mergeExtensionAtPath(
  block: Block,
  path: string[],
  ext: ExtendBlock,
  replacementKeys: ReadonlySet<string>,
  skillContext: boolean,
  logger?: Logger
): Block {
  const property = skillContext ? path[1] : undefined;
  // Never overwrite resolver-generated metadata
  if (property && SKILL_PRESERVE_PROPERTIES.has(property)) return block;

  const list = property
    ? listContentAtPath(
        ext.canonicalBody,
        block.content,
        path,
        ext.content.loc,
        path.length === 2 && SKILL_APPEND_PROPERTIES.has(property)
      )
    : undefined;
  // A list for a property of a skill has the rules of the property
  const isSkillList = list !== undefined && path.length === 2;
  const extContent: BlockContent = isSkillList
    ? { type: 'ObjectContent', properties: { [path[1]!]: list.elements }, loc: list.loc }
    : (list ?? ext.content);

  // Deep path merge - navigate into ObjectContent or MixedContent
  const merged = mergeAtPath(
    block.content,
    isSkillList ? path.slice(0, 1) : path,
    extContent,
    replacementKeys,
    skillContext,
    logger
  );
  const content =
    property && !isSkillList
      ? traceSkillProperty(block.content, merged, path[0]!, property, ext)
      : merged;
  return {
    ...block,
    content,
    canonicalBody: reconcileBlockBodyAtPath(
      block.canonicalBody,
      ext.canonicalBody,
      block.content,
      list ?? ext.content,
      content,
      path
    ),
  };
}

function mergeSkillsBlockContent(
  target: BlockContent,
  ext: BlockContent,
  logger?: Logger
): BlockContent {
  if (
    (target.type !== 'ObjectContent' && target.type !== 'MixedContent') ||
    ext.type !== 'ObjectContent'
  ) {
    return mergeContent(target, ext);
  }

  const properties = { ...target.properties };
  for (const [skillName, extValue] of Object.entries(ext.properties)) {
    const extContent = isObjectContent(extValue)
      ? extValue
      : isSkillRecordCandidate(extValue)
        ? ({
            type: 'ObjectContent',
            properties: extValue,
            loc: ext.loc,
          } as ObjectContent)
        : undefined;

    if (!extContent) {
      throw new ResolveError(
        `Skill '${skillName}' extension must use named object fields so sealed property semantics can be enforced.`,
        ext.loc
      );
    }

    if (properties[skillName] === undefined) {
      logger?.warn(
        `@extend creates new skill "${skillName}" — base does not define it. ` +
          `If this was an overlay targeting an existing skill, verify the base still defines "${skillName}".`
      );
    }
    properties[skillName] = mergeValue(properties[skillName], extContent, new Set(), true, logger);
  }

  return {
    ...target,
    properties,
    ...mergeAuxiliaryContent(target, ext),
  };
}

/**
 * Merge content at a deep path.
 */
function mergeAtPath(
  content: BlockContent,
  path: string[],
  extContent: BlockContent,
  replacementKeys: ReadonlySet<string>,
  skillContext: boolean,
  logger?: Logger
): BlockContent {
  if (path.length === 0) {
    return mergeContent(content, extContent, replacementKeys);
  }

  const currentKey = path[0];
  if (!currentKey) {
    return mergeContent(content, extContent, replacementKeys);
  }

  const rest = path.slice(1);

  if (content.type === 'ObjectContent') {
    const existing = content.properties[currentKey];

    if (rest.length === 0) {
      // We're at the target - merge or set
      if (skillContext && existing === undefined) {
        logger?.warn(
          `@extend creates new skill "${currentKey}" — base does not define it. ` +
            `If this was an overlay targeting an existing skill, verify the base still defines "${currentKey}".`
        );
      }
      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: mergeValue(existing, extContent, replacementKeys, skillContext, logger),
        },
      };
    }

    // Navigate deeper
    if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: mergeAtPathValue(
            existing as Value,
            rest,
            extContent,
            replacementKeys,
            skillContext,
            logger
          ),
        },
      };
    }

    // Path doesn't exist - create it
    return {
      ...content,
      properties: {
        ...content.properties,
        [currentKey]: buildPathValue(rest, extContent),
      },
    };
  }

  if (content.type === 'MixedContent') {
    const existing = content.properties[currentKey];

    if (rest.length === 0) {
      if (skillContext && existing === undefined) {
        logger?.warn(
          `@extend creates new skill "${currentKey}" — base does not define it. ` +
            `If this was an overlay targeting an existing skill, verify the base still defines "${currentKey}".`
        );
      }
      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: mergeValue(existing, extContent, replacementKeys, skillContext, logger),
        },
      };
    }

    if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: mergeAtPathValue(
            existing as Value,
            rest,
            extContent,
            replacementKeys,
            skillContext,
            logger
          ),
        },
      };
    }

    return {
      ...content,
      properties: {
        ...content.properties,
        [currentKey]: buildPathValue(rest, extContent),
      },
    };
  }

  // Can't navigate into TextContent or ArrayContent
  return content;
}

/**
 * Merge at path within a Value.
 */
function mergeAtPathValue(
  value: Value,
  path: string[],
  extContent: BlockContent,
  replacementKeys: ReadonlySet<string>,
  skillContext: boolean,
  logger?: Logger
): Value {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    // Can't navigate into a primitive or array — build path from here
    return buildPathValue(path, extContent);
  }

  const currentKey = path[0];
  if (!currentKey) {
    return mergeValue(value, extContent, replacementKeys, skillContext, logger);
  }

  // The position of a parsed node is not a path an author can target.
  if (isFixedNodeField(value, currentKey)) return value;

  const rest = path.slice(1);
  const obj = value as Record<string, Value>;
  const existing = obj[currentKey];

  if (rest.length === 0) {
    // The value of a skill property has no trace of its own, the skill has it
    const merged =
      skillContext && extContent.type === 'ObjectContent' && isSkillRecordCandidate(existing)
        ? mergeSkillMap(existing, extContent)
        : mergeValue(existing, extContent, replacementKeys, skillContext, logger);
    return repositionNode(obj, { ...obj, [currentKey]: merged }, extContent.loc);
  }

  if (existing && typeof existing === 'object' && !Array.isArray(existing)) {
    const next = {
      ...obj,
      [currentKey]: mergeAtPathValue(
        existing as Value,
        rest,
        extContent,
        replacementKeys,
        skillContext,
        logger
      ),
    };
    return repositionNode(obj, next, extContent.loc);
  }

  const built = { ...obj, [currentKey]: buildPathValue(rest, extContent) };
  return repositionNode(obj, built, extContent.loc);
}

/**
 * Build a nested object from a path and final value.
 */
function buildPathValue(path: string[], extContent: BlockContent): Value {
  if (path.length === 0) {
    return extractValue(extContent);
  }

  const result: Record<string, Value> = {};
  let current = result;

  for (let i = 0; i < path.length - 1; i++) {
    const key = path[i];
    if (key) {
      const next: Record<string, Value> = {};
      current[key] = next;
      current = next;
    }
  }

  const lastKey = path[path.length - 1];
  if (lastKey) {
    current[lastKey] = extractValue(extContent);
  }

  return result;
}

/**
 * Extract a Value from BlockContent.
 */
function extractValue(content: BlockContent): Value {
  switch (content.type) {
    case 'TextContent':
      return content.value;
    case 'ObjectContent':
      return deepClone(content.properties);
    case 'ArrayContent':
      return deepClone(content.elements);
    case 'MixedContent':
      return content.text || content.listItems || content.inlineUses
        ? (deepClone(content) as unknown as Value)
        : deepClone(content.properties);
  }
}

function isMixedContentValue(value: Value): value is Value & MixedContent {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as Record<string, unknown>)['type'] === 'MixedContent' &&
    typeof (value as Record<string, unknown>)['properties'] === 'object'
  );
}

/**
 * Merge a Value with BlockContent.
 */
function mergeValue(
  existing: Value | undefined,
  extContent: BlockContent,
  replacementKeys: ReadonlySet<string> = new Set(),
  skillContext: boolean = false,
  logger?: Logger
): Value {
  if (existing === undefined) {
    return extractValue(extContent);
  }

  // Skill-aware merging: delegate to mergeSkillValue when inside a @skills
  // block. The parser emits nested skill objects (e.g. the value of
  // `code-review` inside `@skills`) as plain `Record<string, Value>`, while
  // synthetic test fixtures sometimes wrap them as ObjectContent nodes —
  // route both shapes through the skill-aware path so replace/append/merge
  // strategies fire on real-world ASTs.
  if (skillContext && extContent.type === 'ObjectContent' && isSkillRecordCandidate(existing)) {
    return mergeSkillValue(existing, extContent, logger);
  }

  const existingMixed = isMixedContentValue(existing) ? existing : undefined;
  if (existingMixed && extContent.type === 'ObjectContent') {
    return {
      ...(deepClone(existingMixed) as unknown as MixedContent),
      properties: mergeRegularProperties(
        existingMixed.properties,
        extContent.properties,
        replacementKeys,
        extContent.loc
      ),
      ...mergeAuxiliaryContent(existingMixed, extContent),
    } as unknown as Value;
  }
  if (existingMixed && extContent.type === 'TextContent') {
    return {
      ...(deepClone(existingMixed) as unknown as MixedContent),
      text: appendText(existingMixed.text, deepClone(extContent)),
    } as unknown as Value;
  }

  // Array merging
  if (Array.isArray(existing) && extContent.type === 'ArrayContent') {
    return uniqueConcat(existing, extContent.elements);
  }

  // Object merging
  if (
    typeof existing === 'object' &&
    existing !== null &&
    !Array.isArray(existing) &&
    extContent.type === 'ObjectContent'
  ) {
    return mergeRegularProperties(
      existing as Record<string, Value>,
      extContent.properties,
      replacementKeys,
      extContent.loc
    );
  }

  if (
    typeof existing === 'object' &&
    existing !== null &&
    !Array.isArray(existing) &&
    extContent.type === 'MixedContent'
  ) {
    const targetProperties = existingMixed
      ? existingMixed.properties
      : (existing as Record<string, Value>);
    const properties = mergeRegularProperties(
      targetProperties,
      extContent.properties,
      replacementKeys,
      extContent.loc
    );
    if (!existingMixed && !extContent.text && !extContent.listItems && !extContent.inlineUses) {
      return properties;
    }
    const text = extContent.text
      ? appendText(existingMixed?.text, extContent.text)
      : existingMixed?.text;
    return {
      ...deepClone(extContent),
      ...(text ? { text } : {}),
      properties,
      ...mergeAuxiliaryContent(
        existingMixed ?? {
          type: 'ObjectContent',
          properties: targetProperties,
          loc: extContent.loc,
        },
        extContent
      ),
    } as unknown as Value;
  }

  // TextContent merging
  if (isTextContent(existing) && extContent.type === 'TextContent') {
    return appendText(existing, extContent);
  }

  // Default - extension wins
  return extractValue(extContent);
}

/**
 * Type guard for values that should be treated as a skill object — either an
 * ObjectContent AST node (synthetic fixtures) or a plain `Record<string, Value>`
 * (real parser output for nested object literals inside `@skills`).
 */
function isSkillRecordCandidate(v: unknown): v is ObjectContentNode | Record<string, Value> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return false;
  }
  if (isObjectContent(v)) {
    return true;
  }
  // Reject other AST content nodes (TextContent, ArrayContent, MixedContent).
  const type = (v as Record<string, unknown>)['type'];
  return (
    type !== 'TextContent' &&
    type !== 'ArrayContent' &&
    type !== 'MixedContent' &&
    type !== 'ObjectContent'
  );
}

/** The fields of an object, undefined for a list, a text or any other parsed node. */
function objectFields(value: Value | undefined): Record<string, Value> | undefined {
  if (!isSkillRecordCandidate(value)) return undefined;
  if (isObjectContent(value)) return value.properties;
  return isParsedNode(value) ? undefined : value;
}

/** A field called `type` does not make an object a node, a node also has a position. */
function isParsedNode(value: Record<string, Value>): boolean {
  return typeof value['type'] === 'string' && isSourceLocation(value['loc']);
}

/**
 * Put the fields of the extension after the ones of the base. For an equal name
 * the field of the extension replaces the one of the base, in its place.
 */
function mergeFields(base: Value | undefined, ext: Value): Value | undefined {
  const baseFields = objectFields(base);
  const extFields = objectFields(ext);
  if (!baseFields || !extFields) return undefined;
  return { ...baseFields, ...deepClone(extFields) };
}

function isListValue(value: unknown): boolean {
  return Array.isArray(value) || isArrayContent(value);
}

/** Whether the value is a list or an object with nothing in it. */
function isEmptyValue(value: Value | undefined): boolean {
  if (isArrayContent(value)) return value.elements.length === 0;
  return Object.keys(objectFields(value) ?? value ?? {}).length === 0;
}

/** A list and an object cannot be merged, so the examples of the base are lost. */
function warnAboutLostExamples(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation,
  logger?: Logger
): void {
  const isMixed =
    (isListValue(base) && objectFields(ext) !== undefined) ||
    (objectFields(base) !== undefined && isListValue(ext));
  if (!isMixed || isEmptyValue(base)) return;
  logger?.warn(
    `@extend at ${loc.file}:${loc.line} replaces the "examples" of the base skill, ` +
      `because one side is a list and the other an object. Write both as named examples to keep them.`
  );
}

/** Append the list of the extension, undefined when the extension has no list. */
function appendList(base: Value | undefined, ext: Value, logger?: Logger): string[] | undefined {
  // Elements come from either plain arrays or ArrayContent nodes.
  const extElems = extractElements(ext);
  if (extElems === null) return undefined;
  const baseElems = extractElements(base);
  if (baseElems !== null) return processAppendWithNegations(baseElems, extElems, logger);
  // Base is not an array - extension array wins (strip negations)
  return extElems.filter((item) => !item.startsWith('!'));
}

/** Merge the examples of a skill: by name, or as lists when both sides are lists. */
function mergeExamples(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation,
  logger?: Logger
): Value | undefined {
  warnAboutLostExamples(base, ext, loc, logger);
  return mergeFields(base, ext) ?? appendList(base, ext, logger);
}

/** Keep which file added each new reference path: the path is relative to it. */
function recordReferenceSources(
  skill: Record<string, Value>,
  before: string[],
  added: string[],
  file: string
): void {
  const paths = added.filter((path) => !path.startsWith('!') && !before.includes(path));
  if (paths.length === 0) return;
  skill['__referenceSources'] = {
    ...(skill['__referenceSources'] as Record<string, Value> | undefined),
    ...Object.fromEntries(paths.map((path) => [path, file])),
  };
}

interface LayerTraceEntry {
  property: string;
  source: string;
  strategy: string;
  action: string;
}

/** The skill with the entries added to its trace of the `@extend` blocks. */
function withLayerTrace(
  skill: Record<string, Value>,
  trace: readonly LayerTraceEntry[]
): Record<string, Value> {
  if (trace.length === 0) return skill;
  const existing = Array.isArray(skill['__layerTrace']) ? (skill['__layerTrace'] as unknown[]) : [];
  return { ...skill, __layerTrace: [...existing, ...trace] as unknown as Value };
}

/** The value of a skill in the content of `@skills`. */
function skillIn(content: BlockContent, name: string): Value | undefined {
  return content.type === 'ObjectContent' || content.type === 'MixedContent'
    ? content.properties[name]
    : undefined;
}

/**
 * Record an `@extend` with a path into a property of a skill. A skill which the
 * `@extend` creates has no layer below, so it gets no trace.
 */
function traceSkillProperty(
  before: BlockContent,
  merged: BlockContent,
  skillName: string,
  property: string,
  ext: ExtendBlock
): BlockContent {
  if (merged.type !== 'ObjectContent' && merged.type !== 'MixedContent') return merged;
  const skill = merged.properties[skillName];
  if (!isSkillRecordCandidate(skill) || !isSkillRecordCandidate(skillIn(before, skillName))) {
    return merged;
  }
  const entry = { property, source: ext.loc.file, ...skillStrategy(property) };
  const traced = isObjectContent(skill)
    ? { ...skill, properties: withLayerTrace(skill.properties, [entry]) }
    : withLayerTrace(skill, [entry]);
  return { ...merged, properties: { ...merged.properties, [skillName]: traced } };
}

/** How an `@extend` changes a property of a skill. */
function skillStrategy(property: string): Pick<LayerTraceEntry, 'strategy' | 'action'> {
  if (SKILL_REPLACE_PROPERTIES.has(property)) return { strategy: 'replace', action: 'replaced' };
  if (SKILL_APPEND_PROPERTIES.has(property)) return { strategy: 'append', action: 'appended' };
  if (SKILL_MERGE_PROPERTIES.has(property)) return { strategy: 'merge', action: 'merged' };
  return { strategy: 'unknown', action: 'merged' };
}

/**
 * Skill-aware merge: applies replace/append/shallow-merge strategies
 * based on the property name within a skill definition.
 *
 * Returns a plain `Record<string, Value>` so the result matches the shape
 * the parser uses for nested skill objects. The previous implementation
 * returned a hybrid that mixed ObjectContent AST fields (`type`, `properties`,
 * `loc`) with the skill properties at top level — convenient for synthetic
 * tests but inconsistent with real parser output and hard to consume.
 */
function mergeSkillValue(
  existing: ObjectContentNode | Record<string, Value>,
  ext: ObjectContent,
  logger?: Logger
): Value {
  const base = propertyBag(existing);
  const trace: LayerTraceEntry[] = [];
  const sealedKeys = resolveSealedKeys(base['sealed']);
  const source = ext.loc?.file;

  for (const [key, extVal] of Object.entries(ext.properties)) {
    // Never overwrite resolver-generated metadata
    if (SKILL_PRESERVE_PROPERTIES.has(key)) continue;
    // Block overrides of sealed replace-strategy properties
    if (sealedKeys.has(key)) {
      throw new ResolveError(
        `Cannot override sealed property '${key}' on skill (sealed by base definition)`
      );
    }
    const baseVal = base[key];
    base[key] = mergeSkillProperty(key, baseVal, extVal, ext.loc, logger);
    if (key === 'references' && source) {
      const before = extractElements(baseVal) ?? [];
      recordReferenceSources(base, before, extractElements(extVal) ?? [], source);
    }
    trace.push({ property: key, source: source ?? '<unknown>', ...skillStrategy(key) });
  }
  return withLayerTrace(base, trace);
}

/**
 * Merge into a map below a skill, such as `inputs`. Its keys are names of the
 * author, so no name has a rule of its own, and the skill has the trace.
 */
function mergeSkillMap(
  existing: ObjectContentNode | Record<string, Value>,
  ext: ObjectContent
): Value {
  const base = propertyBag(existing);
  for (const [key, extVal] of Object.entries(ext.properties)) {
    base[key] = mergeMapValue(base[key], extVal, ext.loc) ?? cloneValue(extVal);
  }
  return base;
}

/** A copy of the fields, regardless of the input shape. */
function propertyBag(value: ObjectContentNode | Record<string, Value>): Record<string, Value> {
  return isObjectContent(value) ? { ...value.properties } : { ...value };
}

/** Merge the fields of two objects, undefined when one side is no object. */
function mergeMapValue(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation
): Value | undefined {
  if (!isObjectValue(base) || !isObjectValue(ext)) return undefined;
  return deepMerge(base, ext, { childLoc: loc });
}

function cloneValue(value: Value): Value {
  return deepClone(value as Record<string, unknown>) as Value;
}

/** Merge one value with the strategy of its name. */
function mergeSkillProperty(
  key: string,
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation,
  logger?: Logger
): Value {
  let merged: Value | undefined;
  if (SKILL_APPEND_PROPERTIES.has(key)) {
    merged =
      key === 'examples' ? mergeExamples(base, ext, loc, logger) : appendList(base, ext, logger);
  } else if (SKILL_MERGE_PROPERTIES.has(key)) {
    merged = mergeFields(base, ext);
  } else if (!SKILL_REPLACE_PROPERTIES.has(key)) {
    merged = mergeMapValue(base, ext, loc);
  }
  // The extension wins outright, also over a value of another shape
  return merged ?? cloneValue(ext);
}

function isObjectValue(value: Value | undefined): value is Value & Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Merge two BlockContent objects - handles same types.
 */
function mergeAuxiliaryContent(
  target: ObjectContent | MixedContent,
  ext: ObjectContent | MixedContent
): Pick<ObjectContent, 'listItems' | 'inlineUses'> {
  const listItems =
    target.listItems || ext.listItems
      ? uniqueConcat(target.listItems ?? [], ext.listItems ?? [])
      : undefined;
  const inlineUses =
    target.inlineUses || ext.inlineUses
      ? uniqueConcat(target.inlineUses ?? [], ext.inlineUses ?? [])
      : undefined;
  return {
    ...(listItems ? { listItems } : {}),
    ...(inlineUses ? { inlineUses } : {}),
  };
}

function mergeSameTypeContent(
  target: BlockContent,
  ext: BlockContent,
  replacementKeys: ReadonlySet<string>
): BlockContent {
  switch (ext.type) {
    case 'TextContent':
      return appendText(target as TextContent, ext);
    case 'ObjectContent':
      return {
        ...ext,
        properties: mergeRegularProperties(
          (target as ObjectContent).properties,
          ext.properties,
          replacementKeys,
          ext.loc
        ),
        ...mergeAuxiliaryContent(target as ObjectContent, ext),
      } as ObjectContent;
    case 'ArrayContent':
      return {
        ...ext,
        elements: uniqueConcat((target as ArrayContent).elements, ext.elements),
      };
    case 'MixedContent':
      return mergeMixedContent(target as MixedContent, ext, replacementKeys);
  }
}

/**
 * Merge two MixedContent objects.
 */
function mergeMixedContent(
  target: MixedContent,
  ext: MixedContent,
  replacementKeys: ReadonlySet<string>
): MixedContent {
  const mergedText = ext.text ? appendText(target.text, ext.text) : target.text;

  return {
    ...ext,
    text: mergedText,
    properties: mergeRegularProperties(target.properties, ext.properties, replacementKeys, ext.loc),
    ...mergeAuxiliaryContent(target, ext),
  } as MixedContent;
}

/**
 * Merge regular block properties, replacing fields explicitly marked with !.
 */
function mergeRegularProperties(
  target: Record<string, Value>,
  ext: Record<string, Value>,
  replacementKeys: ReadonlySet<string>,
  source: SourceLocation
): Record<string, Value> {
  // A replaced field does not merge with the old value. It keeps its place.
  const base = { ...target };
  for (const key of replacementKeys) {
    if (Object.hasOwn(ext, key) && Object.hasOwn(base, key) && !isFixedNodeField(target, key)) {
      base[key] = null;
    }
  }
  const merged = deepMerge(base, ext, { childLoc: source });
  for (const key of replacementKeys) {
    if (isFixedNodeField(target, key)) continue;
    if (Object.prototype.hasOwnProperty.call(ext, key)) {
      merged[key] = deepClone(ext[key]!);
    }
  }
  return repositionNode(target, merged, source);
}

/**
 * Merge two BlockContent objects.
 */
function mergeContent(
  target: BlockContent,
  ext: BlockContent,
  replacementKeys: ReadonlySet<string> = new Set()
): BlockContent {
  // Same type merging
  if (target.type === ext.type) {
    return mergeSameTypeContent(target, ext, replacementKeys);
  }

  // Mixed type merging - Object + Text -> Mixed
  if (target.type === 'ObjectContent' && ext.type === 'TextContent') {
    return {
      type: 'MixedContent',
      text: ext,
      properties: (target as ObjectContent).properties,
      ...mergeAuxiliaryContent(target, {
        type: 'ObjectContent',
        properties: {},
        loc: ext.loc,
      }),
      loc: ext.loc,
    } as MixedContent;
  }

  if (target.type === 'TextContent' && ext.type === 'ObjectContent') {
    return {
      type: 'MixedContent',
      text: target,
      properties: ext.properties,
      ...mergeAuxiliaryContent(
        {
          type: 'ObjectContent',
          properties: {},
          loc: target.loc,
        },
        ext
      ),
      loc: ext.loc,
    } as MixedContent;
  }

  // Mixed + Text
  if (target.type === 'MixedContent' && ext.type === 'TextContent') {
    const mixed = target as MixedContent;
    return {
      ...mixed,
      text: appendText(mixed.text, ext),
    };
  }

  // Mixed + Object
  if (target.type === 'MixedContent' && ext.type === 'ObjectContent') {
    const mixed = target as MixedContent;
    return {
      ...mixed,
      properties: mergeRegularProperties(
        mixed.properties,
        ext.properties,
        replacementKeys,
        ext.loc
      ),
      ...mergeAuxiliaryContent(mixed, ext),
    };
  }

  if (target.type === 'ObjectContent' && ext.type === 'MixedContent') {
    return {
      ...ext,
      properties: mergeRegularProperties(
        target.properties,
        ext.properties,
        replacementKeys,
        ext.loc
      ),
      ...mergeAuxiliaryContent(target, ext),
    };
  }

  // Default - extension wins
  return deepClone(ext);
}

/**
 * Process append-strategy arrays with negation support.
 *
 * Entries in `extItems` starting with `!` are negations — they remove matching
 * entries from `baseItems` (after path normalization). Remaining entries are
 * appended with deduplication.
 */
function processAppendWithNegations(
  baseItems: string[],
  extItems: string[],
  logger?: Logger
): string[] {
  // 1. Partition extension items into negations and additions
  const negations = new Set<string>();
  const additions: string[] = [];
  for (const item of extItems) {
    if (item.startsWith('!')) {
      negations.add(normalizePath(item.slice(1)));
    } else {
      additions.push(item);
    }
  }

  // 2. If no negations, fast path — just deduplicate concat
  if (negations.size === 0) {
    return deduplicateConcat(baseItems, additions);
  }

  // 3. Filter base items, track which negations matched
  const unmatchedNegations = new Set(negations);
  const filtered = baseItems.filter((item) => {
    const normalized = normalizePath(item);
    if (negations.has(normalized)) {
      unmatchedNegations.delete(normalized);
      return false;
    }
    return true;
  });

  // 4. Log unmatched negations (non-blocking)
  for (const unmatchedPath of unmatchedNegations) {
    logger?.warn(`Negation "!${unmatchedPath}" did not match any base entry — it may be stale.`);
  }

  // 5. Append additions with deduplication
  return deduplicateConcat(filtered, additions);
}

/**
 * Concatenate two string arrays with deduplication (preserves order, first occurrence wins).
 */
function deduplicateConcat(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of [...a, ...b]) {
    if (!seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
}

/**
 * Unique concatenation of arrays.
 */
function uniqueConcat<T>(parent: readonly T[], child: readonly T[]): T[] {
  const seen = new Set<string>();
  const result: T[] = [];

  for (const item of [...parent, ...child]) {
    const key = typeof item === 'object' && item !== null ? JSON.stringify(item) : String(item);
    if (!seen.has(key)) {
      seen.add(key);
      result.push(deepClone(item));
    }
  }

  return result;
}
