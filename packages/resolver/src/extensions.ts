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
  mergeSkillField,
  mergeIntoItems,
  stepIntoItems,
  mergeWithEntries,
  plainFields,
  mergeExtendFields,
  stepIntoValue,
  assertEntryTexts,
  uniqueConcat,
  appendSkillList,
  changedSkillTools,
  skillListItems,
  warnAboutLostExamples,
  warnAboutReplacedShortcuts,
  warnAboutLostExamplesAtPath,
  withoutInternalSkillKeys,
  withoutResolverKeys,
  isResolverSkillKey,
  deepClone,
  isTextContent,
  appendText,
  ResolveError,
  getSyntaxFeatureUsages,
  composeBlockBodies,
  moveSkillFileValues,
  prepareBlockContentForMerge,
  reconcileBlockBodyAtPath,
  SKILL_REPLACE_PROPERTY_NAMES,
  assertNotSealed,
  resolveAgentTargetPath,
  contentBesideEntries,
  listContentAtPath,
  listContentOverList,
  withUniqueEntries,
  authoredFields,
  mergeMixedIntoSkillValue,
  keepsText,
  keepStringAtPath,
  isNodeOfType,
  isParserNode,
  normalizePath,
  recordCreatedReferenceSources,
  skillReferenceFiles,
} from '@promptscript/core';
import {
  recordAddedReferences,
  recordContentChanges,
  recordRemovedReferences,
  recordWrittenTools,
} from './extended-content.js';
import { IMPORT_MARKER_PREFIX, getOriginalBlockName } from './imports.js';

// ── Skill-aware merge strategy sets ──────────────────────────────────

/** Properties where the extension value replaces the base value. */
const SKILL_REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

/** Properties where array elements are appended (deduplicated), and examples by name. */
const SKILL_APPEND_PROPERTIES = new Set(['references', 'examples', 'requires', 'scripts']);

/** Properties where objects are shallow-merged (extension wins per key). */
const SKILL_MERGE_PROPERTIES = new Set(['params', 'inputs', 'outputs']);

// ── AST-node type guards ─────────────────────────────────────────────

function isObjectContent(v: unknown): v is ObjectContent {
  return isNodeOfType(v, 'ObjectContent');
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

  const extension = skillContext ? withoutInternalSkillKeys(ext, deepPath, logger) : ext;
  if (!extension) return blocks;

  if (skillContext) {
    assertSkillPathCanExtend(target.content, deepPath, extension);
  }

  const extended = mergeExtension(
    target,
    deepPath,
    extension,
    replacementKeys,
    skillContext,
    logger
  );
  const merged = skillContext
    ? recordCreatedReferenceSources(target, extended, ext.loc.file)
    : extended;
  assertEntryTexts(target.name, target.content, merged.content, ext.loc);
  warnAboutReplacedShortcuts(target, merged, ext.loc, logger);
  const applied = skillContext
    ? {
        ...merged,
        content: recordContentChanges(target, merged.content, deepPath, extension),
      }
    : merged;

  return [...blocks.slice(0, idx), applied, ...blocks.slice(idx + 1)];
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
  assertNotSealed(properties['sealed'], propertyName, ext.loc);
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

  return mergeExtensionAtPath(
    block,
    path,
    withUniqueEntries(ext),
    replacementKeys,
    skillContext,
    logger
  );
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
  if (property && isResolverSkillKey(property)) return block;

  // A skill's own `items` keeps the rules of the skill
  const joinsItems = !(skillContext && path[1] === 'items');
  const list = property
    ? listContentAtPath(
        ext.canonicalBody,
        block.content,
        path,
        ext.content.loc,
        path.length === 2 && SKILL_APPEND_PROPERTIES.has(property),
        joinsItems
      )
    : listContentOverList(ext.canonicalBody, block.content, path, ext.content.loc);
  const newContent =
    skillContext && path.length === 1
      ? withoutResolverKeys(ext.content)
      : contentBesideEntries(ext.canonicalBody, ext.content, block.content, path, joinsItems);
  // A list for a property of a skill has the rules of the property
  const isSkillList = skillContext && list !== undefined && path.length === 2;
  const extContent: BlockContent = isSkillList
    ? { type: 'ObjectContent', properties: { [path[1]!]: list.elements }, loc: list.loc }
    : (list ?? newContent);
  if (property) warnAboutLostExamplesAtPath(block.content, path, list ?? ext.content, logger);

  // Deep path merge - navigate into ObjectContent or MixedContent
  const written = mergeAtPath(
    block.content,
    isSkillList ? path.slice(0, 1) : path,
    extContent,
    replacementKeys,
    skillContext,
    logger,
    joinsItems
  );
  const merged = keepStringAtPath(block.name, path, block.content, written);
  const content =
    property && !isSkillList ? traceSkillProperty(block.content, merged, path, ext) : merged;
  return {
    ...block,
    content,
    canonicalBody: reconcileBlockBodyAtPath(
      block.canonicalBody,
      ext.canonicalBody,
      block.content,
      list ?? ext.content,
      content,
      path,
      joinsItems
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
    properties[skillName] = mergeValue(
      properties[skillName],
      withoutResolverKeys(extContent),
      new Set(),
      true,
      logger
    );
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
  logger?: Logger,
  joinsItems = true
): BlockContent {
  if (path.length === 0) {
    return mergeContent(content, extContent, replacementKeys);
  }

  const currentKey = path[0];
  if (!currentKey) {
    return mergeContent(content, extContent, replacementKeys);
  }

  const rest = path.slice(1);
  const write = (target: Value | undefined, content = extContent): Value =>
    mergeValue(target, content, replacementKeys, skillContext, logger);
  const next = (value: Value): Value =>
    mergeAtPathValue(value, rest, extContent, replacementKeys, skillContext, logger, joinsItems);
  const below = (key: string, value: Value): Value =>
    stepIntoItems(joinsItems ? key : '', value, next) ?? next(value);

  if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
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
          [currentKey]:
            mergeIntoItems(joinsItems ? currentKey : '', existing, extContent, write) ??
            write(existing),
        },
      };
    }

    // Navigate deeper
    if (existing && typeof existing === 'object') {
      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: below(currentKey, existing),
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
  logger?: Logger,
  joinsItems = true
): Value {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    // Can't navigate into a primitive or array — build path from here
    return buildPathValue(path, extContent);
  }

  const currentKey = path[0];
  if (!currentKey) {
    return mergeValue(value, extContent, replacementKeys, skillContext, logger);
  }

  // In a skill an object replaces a text, as in the object form
  const onText = skillContext ? 'replace-text' : 'keep-text';
  const step = stepIntoValue(value, currentKey, extContent.loc, onText);

  const rest = path.slice(1);
  const { existing } = step;
  if (rest.length > 0) {
    if (existing === undefined) return step.write(buildPathValue(rest, extContent));
    const next = (value: Value): Value =>
      mergeAtPathValue(value, rest, extContent, replacementKeys, skillContext, logger, joinsItems);
    // The text at the end of a list `items` keeps its text, also in a skill
    const nextInList = (element: Value): Value =>
      isTextContent(element)
        ? mergeAtPathValue(element, rest, extContent, replacementKeys, false, logger, joinsItems)
        : next(element);
    return step.write(
      stepIntoItems(joinsItems ? currentKey : '', existing, nextInList) ?? next(existing)
    );
  }
  // The value of a skill property has no trace of its own, the skill has it
  const merge = (target: Value | undefined, content: BlockContent): Value =>
    mergeValue(target, content, replacementKeys, false, logger);
  const write = (target: Value | undefined, content = extContent): Value => {
    if (skillContext && content.type === 'ObjectContent') {
      return mergeIntoSkillValue(target, content);
    }
    if (skillContext && content.type === 'MixedContent') {
      return mergeMixedIntoSkillValue(target, content, (fields) => merge(target, fields));
    }
    return merge(target, content);
  };
  const name = joinsItems ? currentKey : '';
  const writeInList = (element: Value, content: BlockContent): Value =>
    isTextContent(element) ? merge(element, content) : write(element, content);
  return step.write(mergeIntoItems(name, existing, extContent, writeInList) ?? write(existing));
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
      return deepClone(content) as unknown as Value;
    case 'ObjectContent':
      return deepClone(plainFields(content));
    case 'ArrayContent':
      return deepClone(content.elements);
    case 'MixedContent':
      return content.text || content.listItems || content.inlineUses
        ? (deepClone(content) as unknown as Value)
        : deepClone(content.properties);
  }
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
  if (keepsText(existing, extContent)) {
    return existing;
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

  const existingMixed = isNodeOfType(existing, 'MixedContent') ? existing : undefined;
  if (existingMixed && extContent.type === 'ObjectContent') {
    return {
      ...(deepClone(existingMixed) as unknown as MixedContent),
      properties: mergeExtendFields(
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
    const target = existing as Record<string, Value>;
    return mergeWithEntries(target, extContent, (fields) =>
      mergeExtendFields(target, fields, replacementKeys, extContent.loc)
    );
  }

  if (
    typeof existing === 'object' &&
    existing !== null &&
    !Array.isArray(existing) &&
    extContent.type === 'MixedContent'
  ) {
    // A text, a placeholder or a type name has no fields of an author
    const targetProperties = authoredFields(existing) ?? {};
    const targetText = existingMixed?.text ?? (isTextContent(existing) ? existing : undefined);
    const text = extContent.text ? appendText(targetText, extContent.text) : targetText;
    const properties = mergeExtendFields(
      targetProperties,
      extContent.properties,
      replacementKeys,
      extContent.loc
    );
    if (!existingMixed && !text && !extContent.listItems && !extContent.inlineUses) {
      return properties;
    }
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
function isSkillRecordCandidate(v: unknown): v is ObjectContent | Record<string, Value> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) {
    return false;
  }
  if (isObjectContent(v)) {
    return true;
  }
  // Reject the other nodes of the parser, such as a text or a type name.
  return !isParserNode(v);
}

/** The fields of an object, undefined for a list, a text or any other parsed node. */
function objectFields(value: Value | undefined): Record<string, Value> | undefined {
  if (!isSkillRecordCandidate(value)) return undefined;
  if (isObjectContent(value)) return value.properties;
  return isParserNode(value) ? undefined : value;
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

/** Merge the examples of a skill: by name, or as lists when both sides are lists. */
function mergeExamples(
  base: Value | undefined,
  ext: Value,
  loc: SourceLocation,
  logger?: Logger
): Value | undefined {
  warnAboutLostExamples(base, ext, loc, logger);
  return mergeFields(base, ext) ?? appendSkillList(base, ext, logger);
}

/**
 * Keep the new reference paths and which file added each: the path is relative to it. A path which
 * the skill already has gets the file as one more, unless the same list removes it first.
 */
function recordReferenceSources(
  skill: Record<string, Value>,
  before: string[],
  items: string[],
  file: string
): void {
  const removed = new Set(
    items.filter((item) => item.startsWith('!')).map((item) => normalizePath(item.slice(1)))
  );
  const kept = before.filter((path) => !removed.has(normalizePath(path)));
  const listed = items.filter((item) => !item.startsWith('!'));
  if (listed.length === 0) return;
  const paths = listed.filter((path) => !kept.includes(path));
  const again = listed.filter((path) => kept.includes(path));
  const files = skillReferenceFiles({ ...skill, references: again }, '');
  const joined = [...files].filter(([, own]) => own.some((source) => source !== file));
  Object.assign(skill, recordAddedReferences(skill, paths));
  if (paths.length + joined.length === 0) return;
  skill['__referenceSources'] = {
    ...(skill['__referenceSources'] as Record<string, Value> | undefined),
    ...Object.fromEntries(joined.map(([path, own]) => [path, [...new Set([...own, file])]])),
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

function hasProperties(content: BlockContent): content is ObjectContent | MixedContent {
  return content.type === 'ObjectContent' || content.type === 'MixedContent';
}

/**
 * Record an `@extend` with a path into a property of a skill. A skill which the
 * `@extend` creates has no layer below, so it gets no trace.
 */
function traceSkillProperty(
  before: BlockContent,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock
): BlockContent {
  const [skillName, property] = path as [string, string];
  if (!hasProperties(before) || !hasProperties(merged)) return merged;
  const skill = merged.properties[skillName];
  if (!isSkillRecordCandidate(skill)) return merged;
  if (!isSkillRecordCandidate(before.properties[skillName])) return merged;
  // A text at the content path goes after the text of the skill
  const appends = property === 'content' && path.length === 2 && ext.content.type === 'TextContent';
  const how = appends ? { strategy: 'append', action: 'appended' } : skillStrategy(property);
  const entry = { property, source: ext.loc.file, ...how };
  const traced = withLayerTrace(skill, [entry]);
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
  existing: ObjectContent | Record<string, Value>,
  ext: ObjectContent,
  logger?: Logger
): Value {
  const base = propertyBag(existing);
  const trace: LayerTraceEntry[] = [];
  const sealed = base['sealed'];
  const source = ext.loc.file;

  for (const [key, extVal] of Object.entries(ext.properties)) {
    // Never overwrite resolver-generated metadata
    if (isResolverSkillKey(key)) continue;
    // Block overrides of sealed replace-strategy properties
    assertNotSealed(sealed, key, ext.loc);
    const baseVal = base[key];
    if (key === 'allowedTools') Object.assign(base, recordWrittenTools(base, extVal));
    base[key] = mergeSkillProperty(key, baseVal, extVal, ext.loc, logger);
    if (key === 'references' && source) {
      const before = skillListItems(baseVal) ?? [];
      const items = skillListItems(extVal) ?? [];
      const removed = items.filter((item) => item.startsWith('!')).map((item) => item.slice(1));
      Object.assign(base, recordRemovedReferences(base, removed, source));
      recordReferenceSources(base, before, items, source);
    }
    trace.push({ property: key, source, ...skillStrategy(key) });
  }
  // Dash entries next to an `items` field are kept apart from it, and both are its value
  return withLayerTrace(plainFields({ ...ext, properties: base }), trace);
}

/**
 * Merge an object into a value below a skill, such as `inputs`. Its keys are names
 * of the author, so no name has a rule of its own: lists append, as in an `@extend`
 * of the skill. The skill has the trace.
 */
function mergeIntoSkillValue(existing: Value | undefined, ext: ObjectContent): Value {
  const mergeFieldsOf = (fields: Record<string, Value>): Value | undefined =>
    mergeSkillField(existing, fields, ext.loc);
  // A value with a text keeps its dash entries apart from its fields
  const merged = isNodeOfType(existing, 'MixedContent')
    ? mergeFieldsOf(ext.properties)
    : mergeWithEntries(existing, ext, mergeFieldsOf);
  if (merged === undefined) return extractValue(ext);
  if (!isNodeOfType(existing, 'MixedContent')) return merged;
  return {
    ...(merged as Record<string, Value>),
    ...mergeAuxiliaryContent(existing, ext),
  } as unknown as Value;
}

/** A copy of the fields, regardless of the input shape. */
function propertyBag(value: ObjectContent | Record<string, Value>): Record<string, Value> {
  return isObjectContent(value) ? { ...value.properties } : { ...value };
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
  if (base !== undefined && keepsText(base, ext)) return base;
  let merged: Value | undefined;
  if (SKILL_APPEND_PROPERTIES.has(key)) {
    merged =
      key === 'examples'
        ? mergeExamples(base, ext, loc, logger)
        : appendSkillList(base, ext, logger);
  } else if (SKILL_MERGE_PROPERTIES.has(key)) {
    merged = mergeFields(base, ext);
  } else if (key === 'allowedTools') {
    merged = changedSkillTools(base, ext);
  } else if (!SKILL_REPLACE_PROPERTIES.has(key)) {
    merged = mergeSkillField(base, ext, loc);
  }
  // The extension wins outright, also over a value of another shape
  return merged ?? cloneValue(ext);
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
        properties: mergeExtendFields(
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
    properties: mergeExtendFields(target.properties, ext.properties, replacementKeys, ext.loc),
    ...mergeAuxiliaryContent(target, ext),
  } as MixedContent;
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
      properties: mergeExtendFields(mixed.properties, ext.properties, replacementKeys, ext.loc),
      ...mergeAuxiliaryContent(mixed, ext),
    };
  }

  if (target.type === 'ObjectContent' && ext.type === 'MixedContent') {
    return {
      ...ext,
      properties: mergeExtendFields(target.properties, ext.properties, replacementKeys, ext.loc),
      ...mergeAuxiliaryContent(target, ext),
    };
  }

  // Default - extension wins
  return deepClone(ext);
}
