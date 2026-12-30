import {
  type ArrayElementNode,
  type FieldEntry,
  type MixedContent,
  type ObjectContent,
  type Program,
  type Block,
  type BlockBody,
  type ExtendBlock,
  type BlockContent,
  type OverrideBlock,
  type Value,
  type ValueNode,
  type SourceLocation,
  type UseDeclaration,
  type TextEdit,
  type TextPart,
  DEFINITION_BASES_KEY,
  EQUAL_DEFINITIONS_KEY,
  TEXT_PARTS,
  allPlaces,
  blockBodyToContent,
  findTextPart,
  isPositionKey,
  isSourceLocation,
  isTextContent,
  equalCopies,
  type EqualSkillCopies,
  valueNodeToValue,
} from '@promptscript/core';

/**
 * Callback function for text content. `inDefault` is true for a text in the `= value` default of
 * a field, which no target prints.
 */
export type TextCallback = (
  text: string,
  loc: SourceLocation,
  inDefault?: boolean,
  copies?: readonly EqualSkillCopies[]
) => void;

/**
 * Callback function for blocks.
 */
export type BlockCallback = (block: Block | ExtendBlock) => void;

/**
 * Callback function for use declarations.
 */
export type UseCallback = (use: UseDeclaration) => void;

/**
 * Options for walkText.
 *
 * @internal
 */
export interface WalkTextOptions {
  /**
   * Property names to exclude from walking, at every depth under every block.
   * For skill resource lists use `skipSkillResources`, which is scoped to
   * `@skills.<name>.resources`.
   */
  excludeProperties?: string[];
  /**
   * Skip skill resource lists (`@skills.<name>.resources`, including the same
   * path reached through `@extend` and `@override`). The `resources` key under
   * any other block or property is still scanned.
   */
  skipSkillResources?: boolean;
  /**
   * Give the callback the equal definitions of the skill whose text it gets, so a rule reads
   * their places.
   */
  equalDefinitions?: boolean;
}

/**
 * Walk all text content in the AST.
 * Visits text in blocks, extend blocks, override replacements, and nested content.
 *
 * @internal
 */
export function walkText(ast: Program, callback: TextCallback, options?: WalkTextOptions): void {
  const exclude = options?.excludeProperties ? new Set(options.excludeProperties) : undefined;
  const skipResources = options?.skipSkillResources === true;

  // Walk blocks
  for (const block of ast.blocks) {
    const withCopies = block.name === 'skills' && options?.equalDefinitions === true;
    let content = block.name === 'skills' ? withoutSkillMetadata(block.content) : block.content;
    if (block.name === 'guards') content = withoutGuardCopies(content);
    if (skipResources) content = withoutSkillResources([block.name], content);
    const body = withoutDefaultResources([block.name], block.canonicalBody, skipResources);
    const walkOne = withCopies ? walkSkillsWithCopies : walkPlainBlock;
    walkOne(block, content, callback, exclude, body);
    walkPresentationTitles(block.canonicalBody, callback);
  }

  // Walk extend blocks
  for (const ext of ast.extends) {
    const content = skipResources
      ? withoutSkillResources(ext.targetPath.split('.'), ext.content)
      : ext.content;
    const path = ext.targetPath.split('.');
    const body = withoutDefaultResources(path, ext.canonicalBody, skipResources);
    walkBlockContent(content, ext.loc, callback, exclude, body);
    walkPresentationTitles(ext.canonicalBody, callback);
  }

  // Walk override replacements. Their payload lives on `replacement` rather
  // than `content`, so text rules would otherwise never see it on an
  // unresolved program.
  for (const override of ast.overrides ?? []) {
    walkOverrideReplacement(override, callback, exclude, skipResources);
  }
}

/** Walk the content of a block. */
function walkPlainBlock(
  block: Block,
  content: BlockContent,
  callback: TextCallback,
  exclude: Set<string> | undefined,
  body: BlockBody | undefined
): void {
  walkBlockContent(content, block.loc, callback, exclude, body);
}

/** Walk a `@skills` block, and name the equal definitions of the skill of each text. */
function walkSkillsWithCopies(
  block: Block,
  content: BlockContent,
  callback: TextCallback,
  exclude: Set<string> | undefined,
  body: BlockBody | undefined
): void {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') {
    walkBlockContent(content, block.loc, callback, exclude, body);
    return;
  }
  // The metadata is gone from `content`, so the copies are read from the block
  const records = (block.content as ObjectContent).properties;
  const entries = Object.entries(content.properties);
  const hasCopies = ([name]: [string, Value]): boolean => equalCopies(records[name]).length > 0;
  const others = entries.filter((entry) => !hasCopies(entry));
  const rest = { ...content, properties: Object.fromEntries(others) };
  walkBlockContent(rest, block.loc, callback, exclude, body);

  for (const [name, skill] of entries.filter(hasCopies)) {
    const copies = equalCopies(records[name]);
    const withCopies: TextCallback = (text, loc, inDefault) =>
      callback(text, loc, inDefault, copies);
    const alone: ObjectContent = {
      type: 'ObjectContent',
      properties: Object.fromEntries([[name, skill]]),
      loc: content.loc,
    };
    walkBlockContent(alone, block.loc, withCopies, exclude, body);
  }
}

/**
 * Keys the resolver writes on skill records. They hold file paths and merge
 * bookkeeping, no formatter emits them, and the resolver sets them itself:
 * `__baseSource` is overwritten, `__layerTrace` records each `@extend` and
 * `__composedFrom` each composed phase. A path there is not prompt text, and a
 * random path segment would read as Base64 to the obfuscation scan.
 */
const RESOLVER_SKILL_METADATA = [
  '__baseSource',
  '__referenceSources',
  '__layerTrace',
  '__composedFrom',
  '__replacedContent',
  '__appendedContent',
  '__inheritedContent',
  '__replacedText',
  '__addedTools',
  '__phaseTools',
  '__removedTools',
  '__removedReferences',
  '__listsFile',
  '__sealedBy',
  EQUAL_DEFINITIONS_KEY,
  DEFINITION_BASES_KEY,
];

/**
 * Drop the resolver metadata from each skill. Only these keys on skill records
 * are skipped; the same keys anywhere else, and every other key of a skill
 * (`__rawFrontmatter` included, it is shipped text), are still scanned.
 */
function withoutSkillMetadata(content: BlockContent): BlockContent {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const entries = Object.entries(content.properties).map(([name, skill]): [string, Value] => {
    const fields = asRecord(skill);
    if (!fields) return [name, skill];
    const rest = { ...fields };
    for (const key of RESOLVER_SKILL_METADATA) delete rest[key];
    return [name, rest];
  });
  // `fromEntries` keeps an entry named `__proto__`, which an assignment loses
  return { ...content, properties: Object.fromEntries(entries) };
}

/**
 * Drop from `__resolvedRequires` the text which repeats the guard it names, so a
 * text is scanned once, in the guard which has it. A name is walked where a
 * `requires` lists it. Every other item is scanned, since formatters print it.
 */
function withoutGuardCopies(content: BlockContent): BlockContent {
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const guards = content.properties;
  const required = new Set(
    Object.values(guards).flatMap((guard) => {
      const names = asRecord(guard)?.['requires'];
      return Array.isArray(names) ? names : [];
    })
  );
  const entries = Object.entries(guards).map(([name, guard]): [string, Value] => {
    const items = asRecord(guard)?.['__resolvedRequires'];
    if (!Array.isArray(items)) return [name, guard];
    const left = items.flatMap((item): Value[] => {
      if (!isGuardCopy(item, guards)) return [item];
      const dep = asRecord(item)!['name']!;
      return required.has(dep) ? [] : [{ name: dep }];
    });
    return [name, { ...(guard as Record<string, Value>), __resolvedRequires: left }];
  });
  return { ...content, properties: Object.fromEntries(entries) };
}

/** Whether an item holds only the name and the text of a guard of the block. */
function isGuardCopy(item: Value, guards: Record<string, Value>): boolean {
  const { name, content, ...rest } = asRecord(item) ?? {};
  if (typeof name !== 'string' || typeof content !== 'string') return false;
  if (Object.keys(rest).length > 0 || !Object.hasOwn(guards, name)) return false;
  const source = asRecord(guards[name])?.['content'] ?? '';
  return content === (isTextContent(source) ? source.value : source);
}

function asRecord(value: Value | undefined): Record<string, Value> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, Value>)
    : undefined;
}

/**
 * Drop skill `resources` from content found at `path` (block name, or the
 * dot-split target path of an extend/override). Only `skills.<name>.resources`
 * is affected: `resources` under any other block or key is left in place.
 */
function withoutSkillResources(path: string[], content: BlockContent): BlockContent {
  if (path[0] !== 'skills' || path.length > 3) return content;
  if (path.length === 3) {
    // The target is the resource list itself.
    return path[2] === 'resources'
      ? { type: 'ObjectContent', properties: {}, loc: content.loc }
      : content;
  }
  if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return content;
  const fields = Object.entries(content.properties);
  const entries =
    path.length === 2
      ? fields.filter(([key]) => key !== 'resources')
      : fields.map(withoutResourcesField);
  return { ...content, properties: Object.fromEntries(entries) };
}

function withoutResourcesField([name, value]: [string, Value]): [string, Value] {
  const fields = asRecord(value);
  if (!fields) return [name, value];
  const rest = { ...fields };
  delete rest['resources'];
  return [name, rest];
}

/** Drop `resources` from the `= value` default of each skill, which only the canonical body holds. */
function withoutDefaultResources(
  path: string[],
  body: BlockBody | undefined,
  skip: boolean
): BlockBody | undefined {
  if (!skip || !body || path.length !== 1 || path[0] !== 'skills') return body;
  const entries = body.entries.map((entry) => {
    if (entry.type !== 'FieldEntry' || entry.defaultValue?.type !== 'ObjectValueNode') return entry;
    const fields = entry.defaultValue.fields.filter((field) => field.name !== 'resources');
    return { ...entry, defaultValue: { ...entry.defaultValue, fields } };
  });
  return { ...body, entries };
}

function walkOverrideReplacement(
  override: OverrideBlock,
  callback: TextCallback,
  exclude?: Set<string>,
  skipResources = false
): void {
  const { replacement } = override;
  if (replacement.type === 'BlockReplacement') {
    const body = blockBodyToContent(replacement.body);
    walkBlockContent(
      skipResources ? withoutSkillResources(override.targetPath.split('.'), body) : body,
      replacement.loc ?? override.loc,
      callback,
      exclude,
      withoutDefaultResources(override.targetPath.split('.'), replacement.body, skipResources)
    );
    walkPresentationTitles(replacement.body, callback);
    return;
  }

  const loc = replacement.loc ?? override.loc;
  const value = valueNodeToValue(replacement.value);
  if (
    skipResources &&
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    !isTextContent(value) &&
    !isParserNode(value as Record<string, Value>)
  ) {
    const scoped = withoutSkillResources(override.targetPath.split('.'), {
      type: 'ObjectContent',
      properties: value as Record<string, Value>,
      loc,
    });
    const { properties } = scoped as ObjectContent;
    walkObjectFields(properties, loc, callback, exclude, replacement.value);
    return;
  }
  if (skipResources && isSkillResourcesPath(override.targetPath)) return;
  walkValue(value, loc, callback, exclude, replacement.value);
}

function isSkillResourcesPath(targetPath: string): boolean {
  const path = targetPath.split('.');
  return path.length === 3 && path[0] === 'skills' && path[2] === 'resources';
}

function walkPresentationTitles(body: BlockBody | undefined, callback: TextCallback): void {
  for (const entry of body?.entries ?? []) {
    if (entry.type === 'PresentationEntry') {
      callback(entry.title, entry.titleLoc);
    }
  }
}

/**
 * Walk all blocks in the AST.
 *
 * @internal
 */
export function walkBlocks(ast: Program, callback: BlockCallback): void {
  for (const block of ast.blocks) {
    callback(block);
  }
  for (const ext of ast.extends) {
    callback(ext);
  }
}

/**
 * Get the block name from a Block or ExtendBlock.
 * Block has `name`, ExtendBlock has `targetPath` (dot-separated, first segment is the block name).
 */
export function getBlockName(block: Block | ExtendBlock): string {
  if (block.type === 'Block') return block.name;
  return block.targetPath.split('.')[0]!;
}

/**
 * Walk all use declarations in the AST.
 *
 * @internal
 */
export function walkUses(ast: Program, callback: UseCallback): void {
  for (const use of ast.uses) {
    callback(use);
  }
}

/** Canonical nodes that hold the source locations plain values do not carry. */
interface ContentNodes {
  fields: ReadonlyMap<string, FieldEntry>;
  items: readonly ArrayElementNode[];
}

function contentNodes(body: BlockBody | undefined): ContentNodes {
  const fields = new Map<string, FieldEntry>();
  const items: ArrayElementNode[] = [];
  for (const entry of body?.entries ?? []) {
    if (entry.type === 'FieldEntry') fields.set(entry.name, entry);
    if (entry.type === 'ListEntry') {
      items.push({ type: 'ArrayElementNode', value: entry.value, loc: entry.loc });
    }
  }
  return { fields, items };
}

/**
 * Walk content within a block.
 */
function walkBlockContent(
  content: BlockContent,
  fallbackLoc: SourceLocation,
  callback: TextCallback,
  exclude?: Set<string>,
  body?: BlockBody
): void {
  const loc = content.loc ?? fallbackLoc;
  const nodes = contentNodes(body);
  switch (content.type) {
    case 'TextContent':
      callback(content.value, loc);
      break;
    case 'ArrayContent':
      walkArrayElements(content.elements, loc, callback, exclude, nodes.items);
      break;
    case 'MixedContent':
      if (content.text) callback(content.text.value, content.text.loc ?? fallbackLoc);
      walkContentProperties(content, loc, callback, exclude, nodes);
      break;
    case 'ObjectContent':
      walkContentProperties(content, loc, callback, exclude, nodes);
      break;
  }
}

/**
 * Walk the properties and dash list items of object or mixed content.
 */
function walkContentProperties(
  content: ObjectContent | MixedContent,
  loc: SourceLocation,
  callback: TextCallback,
  exclude: Set<string> | undefined,
  { fields, items }: ContentNodes
): void {
  for (const [key, value] of Object.entries(content.properties)) {
    if (exclude?.has(key)) continue;
    const field = fields.get(key);
    // Without an `items` field, the dash list is projected onto `items`.
    if (!field && key === 'items' && Array.isArray(value)) {
      walkArrayElements(value, loc, callback, exclude, items);
    } else {
      walkField(value, loc, callback, exclude, field);
    }
  }
  if (content.listItems) walkArrayElements(content.listItems, loc, callback, exclude, items);
}

/**
 * Walk array elements looking for text content.
 */
function walkArrayElements(
  elements: Value[],
  loc: SourceLocation,
  callback: TextCallback,
  exclude?: Set<string>,
  nodes?: readonly ArrayElementNode[]
): void {
  // A stale body must not label an element with the location of another one.
  const aligned = nodes?.length === elements.length ? nodes : undefined;
  elements.forEach((element, index) => {
    const node = aligned?.[index];
    walkValue(element, node?.loc ?? loc, callback, exclude, node?.value);
  });
}

/**
 * Walk a value looking for text content.
 */
function walkValue(
  value: Value,
  loc: SourceLocation,
  callback: TextCallback,
  exclude?: Set<string>,
  node?: ValueNode
): void {
  const valueLoc = node?.loc ?? loc;
  if (typeof value === 'string') {
    for (const place of allPlaces(valueLoc)) callback(value, place);
  } else if (Array.isArray(value)) {
    walkArrayElements(
      value,
      valueLoc,
      callback,
      exclude,
      node?.type === 'ArrayValueNode' ? node.elements : undefined
    );
  } else if (value !== null && typeof value === 'object') {
    const record = value as Record<string, Value>;
    const fields = isParserNode(record)
      ? withoutPosition(record)
      : walkTextContent(record, valueLoc, callback, node);
    // Regular object or non-TextContent AST node - recurse into properties
    walkObjectFields(fields, valueLoc, callback, exclude, node);
  }
}

/** Values for which the parser keeps a source position under `loc`. */
const POSITIONED_VALUES: ReadonlySet<unknown> = new Set([
  'TypeExpression',
  'TemplateExpression',
  'ParamDefinition',
  'ObjectContent',
  'ArrayContent',
  'MixedContent',
  'InlineUseDeclaration',
  'PathReference',
  'ParamArgument',
]);

/**
 * Whether a value is one which the parser made and placed. An author cannot
 * write a location under `loc`, so a `loc` of an author does not match.
 */
function isParserNode(value: Record<string, Value>): boolean {
  return POSITIONED_VALUES.has(value['type']) && isSourceLocation(value['loc']);
}

/**
 * A source position is not text, and its file path must not be read as one.
 * `@extend` can merge the keys of an author into a position, so the other keys
 * of `loc` are left to walk.
 */
function withoutPosition(value: Record<string, Value>): Record<string, Value> {
  const { loc, ...rest } = value;
  const others = Object.entries(loc as object).filter(([key]) => !isPositionKey(key));
  return others.length > 0 ? { ...rest, loc: Object.fromEntries(others) } : rest;
}

/**
 * Report the text of a TextContent node. `@extend` can add keys to such a node, and they ship too,
 * so returns the fields that are left to walk. A `loc` that is not a location is a key from a
 * file, so it is left to walk as well.
 */
function walkTextContent(
  value: Record<string, Value>,
  loc: SourceLocation,
  callback: TextCallback,
  node?: ValueNode
): Record<string, Value> {
  const { type, value: text, loc: textLoc, ...rest } = value;
  if (type !== 'TextContent' || typeof text !== 'string') return value;
  if (isSourceLocation(textLoc)) {
    callback(text, textLoc);
    return withoutPosition({ ...rest, loc: textLoc });
  }
  const written =
    node?.type === 'ObjectValueNode'
      ? node.fields.find((field) => field.name === 'value')
      : undefined;
  callback(text, written?.value.loc ?? loc);
  return textLoc === undefined ? rest : { ...rest, loc: textLoc };
}

/**
 * Walk the fields of a plain object value.
 */
function walkObjectFields(
  value: Record<string, Value>,
  loc: SourceLocation,
  callback: TextCallback,
  exclude?: Set<string>,
  node?: ValueNode
): void {
  const fields = new Map(
    node?.type === 'ObjectValueNode' ? node.fields.map((field) => [field.name, field]) : []
  );
  for (const [key, item] of Object.entries(value)) {
    if (exclude?.has(key)) continue;
    walkField(item, loc, callback, exclude, fields.get(key));
  }
  // The keys of a text are not in `value`, and their defaults are still to walk
  for (const key of ['type', 'value']) {
    const field = fields.get(key);
    if (field && !Object.hasOwn(value, key) && !exclude?.has(key)) {
      walkDefault(field.defaultValue, callback, exclude);
    }
  }
}

/** Walk the value of a field, and its default, which only the canonical node holds. */
function walkField(
  value: Value,
  loc: SourceLocation,
  callback: TextCallback,
  exclude?: Set<string>,
  field?: Pick<FieldEntry, 'value' | 'defaultValue' | 'loc'>
): void {
  walkValue(value, field?.loc ?? loc, callback, exclude, field?.value);
  walkDefault(field?.defaultValue, callback, exclude);
}

function walkDefault(
  fallback: ValueNode | undefined,
  callback: TextCallback,
  exclude?: Set<string>
): void {
  if (!fallback) return;
  const inDefault: TextCallback = (text, at) => callback(text, at, true);
  walkValue(valueNodeToValue(fallback), fallback.loc, inDefault, exclude, fallback);
}

/**
 * Compute the actual source location of a character offset within a text block.
 * Given the text block's starting location and a character index within the text,
 * returns the adjusted SourceLocation pointing to the exact line and column.
 *
 * @internal
 */
export function offsetLocation(
  baseLoc: SourceLocation,
  text: string,
  charIndex: number
): SourceLocation {
  const parts = baseLoc[TEXT_PARTS];
  const found = parts && findTextPart(parts, text, charIndex);
  if (found) return partOffset(found.part, found.index);

  let line = baseLoc.line;
  let column = baseLoc.column;

  for (let i = 0; i < charIndex && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      column = 1;
    } else {
      column++;
    }
  }

  return {
    file: baseLoc.file,
    line,
    column,
    offset: baseLoc.offset !== undefined ? baseLoc.offset + charIndex : undefined,
  };
}

/** Where the character at `index` of a part is written. */
function partOffset(part: TextPart, index: number): SourceLocation {
  // A part whose lines are not those of the file can only name its start
  if (part.reshaped) return part.loc;
  if (part.from) {
    const placed = part.from.edits.find(
      (edit) => index >= edit.at && index < edit.at + edit.length
    );
    if (placed?.value) return partOffset(placed.value, index - placed.at);
    return placed?.loc ?? partOffset(part.from.part, sourceIndex(part.from.edits, index));
  }
  return offsetLocation(part.loc, part.text, index);
}

/**
 * The index in the source text of the character at `index` of the new one. A
 * position inside a replacement is the start of what was replaced.
 */
function sourceIndex(edits: readonly TextEdit[], index: number): number {
  let grown = 0;
  for (const edit of edits) {
    if (index < edit.at) break;
    if (index < edit.at + edit.length) return edit.at - grown;
    grown += edit.length - edit.sourceLength;
  }
  return index - grown;
}

/**
 * The location of a finding for a rule which reports the start of a text. A
 * joined text has a part for each file, so the finding is placed in its part.
 *
 * @internal
 */
export function partLocation(loc: SourceLocation, text: string, charIndex: number): SourceLocation {
  return loc[TEXT_PARTS] ? offsetLocation(loc, text, charIndex) : loc;
}

/**
 * Check if a block has any meaningful content.
 *
 * @internal
 */
export function hasContent(content: BlockContent): boolean {
  switch (content.type) {
    case 'TextContent':
      return content.value.trim().length > 0;
    case 'ObjectContent':
      return Object.keys(content.properties).length > 0;
    case 'ArrayContent':
      return content.elements.length > 0;
    case 'MixedContent':
      return (
        (content.text?.value?.trim().length ?? 0) > 0 || Object.keys(content.properties).length > 0
      );
  }
}
