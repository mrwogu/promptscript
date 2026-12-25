import { isTextContent } from './utils/merge.js';
import { findNodeOfType, isNodeOfType } from './utils/content-nodes.js';
import { valueText } from './utils/plain-value.js';
import type {
  Program,
  ParamDefinition,
  ParamArgument,
  ParamType,
  Value,
  Block,
  BlockBody,
  BlockEntry,
  BlockContent,
  OverrideBlock,
  OverrideReplacement,
  TextContent,
  TemplateExpression,
  SourceLocation,
  ValueNode,
} from './types/index.js';
import { TEXT_PARTS, type TextPart } from './types/source.js';
import {
  MissingParamError,
  UnknownParamError,
  ParamTypeMismatchError,
  UndefinedVariableError,
  ResolveError,
} from './errors/index.js';
import {
  blockBodyToContent,
  createBlockBody,
  reconcileValueNode,
  valueNodeToValue,
} from './canonical-ast.js';
import { isSourceLocation, replacedText, reshapedLocation } from './utils/source-location.js';

/**
 * Context for template interpolation.
 */
export interface TemplateContext {
  /** Bound parameter values */
  params: Map<string, Value>;
  /** Source file being interpolated (for error messages) */
  sourceFile: string;
  /**
   * Whether `__fileValues` can be read. Only for a caller which refuses that key
   * in the text of a user, see {@link FILE_VALUES_KEY}.
   */
  trustFileValues?: boolean;
  /** The arguments which were written, so that a filled parameter keeps its place */
  args?: readonly ParamArgument[];
}

/**
 * The key under which the resolver keeps the values of a skill as its SKILL.md
 * gives them. A value which is still the same comes from that file, so a
 * `{{name}}` without a value stays as it is written there. The resolver refuses
 * the key in a .prs file and removes it from the final result.
 *
 * @internal Shared by the resolver.
 */
export const FILE_VALUES_KEY = '__fileValues';

/**
 * The entry of `__fileValues` with the path of the file of the skill. Its
 * `content` entry is the text of the body.
 *
 * @internal Shared by the resolver.
 */
export const FILE_PATH_KEY = '__file';

/**
 * The entry of `__fileValues` with the paths of the values which another file
 * gave, by their key. A local SKILL.md can take the place of an imported file.
 *
 * @internal Shared by the resolver.
 */
export const OTHER_FILES_KEY = '__otherFiles';

/**
 * The key under which binding keeps the values of the parameters of a file, as
 * pairs of name and text, for a skill from a SKILL.md. The resolver fills the raw
 * frontmatter with them, because a value must be written as YAML there. It is
 * handled like {@link FILE_VALUES_KEY}.
 *
 * @internal Shared by the resolver.
 */
export const BOUND_NAMES_KEY = '__boundNames';

/**
 * Type guard to check if a value is a TemplateExpression. A map of the author with
 * `type: "TemplateExpression"` is none.
 */
export function isTemplateExpression(value: unknown): value is TemplateExpression {
  return isNodeOfType(value, 'TemplateExpression');
}

/**
 * Get the string representation of a ParamType for error messages.
 */
function paramTypeToString(paramType: ParamType): string {
  switch (paramType.kind) {
    case 'string':
      return 'string';
    case 'number':
      return 'number';
    case 'boolean':
      return 'boolean';
    case 'enum':
      return `enum(${paramType.options.map((o) => `"${o}"`).join(', ')})`;
  }
}

/**
 * Get the type name of a value.
 */
function getValueType(value: Value): string {
  if (value === null) return 'null';
  if (typeof value === 'string') return 'string';
  if (typeof value === 'number') return 'number';
  if (typeof value === 'boolean') return 'boolean';
  if (Array.isArray(value)) return 'array';
  if (isTextContent(value)) return 'string';
  if (isTemplateExpression(value)) return 'template';
  return 'object';
}

/**
 * Validate that a value matches the expected parameter type.
 */
function validateParamType(
  paramName: string,
  value: Value,
  expectedType: ParamType,
  location?: SourceLocation
): void {
  const actualType = getValueType(value);
  const expected = paramTypeToString(expectedType);

  switch (expectedType.kind) {
    case 'string':
      if (actualType !== 'string') {
        throw new ParamTypeMismatchError(paramName, expected, actualType, { location });
      }
      break;

    case 'number':
      if (actualType !== 'number') {
        throw new ParamTypeMismatchError(paramName, expected, actualType, { location });
      }
      break;

    case 'boolean':
      if (actualType !== 'boolean') {
        throw new ParamTypeMismatchError(paramName, expected, actualType, { location });
      }
      break;

    case 'enum':
      if (actualType !== 'string' || !expectedType.options.includes(value as string)) {
        throw new ParamTypeMismatchError(paramName, expected, String(value), { location });
      }
      break;
  }
}

/**
 * Bind parameter arguments to parameter definitions.
 *
 * @param args - Arguments provided at the call site
 * @param defs - Parameter definitions from the template
 * @param templatePath - Path to the template file (for error messages)
 * @param callLocation - Location of the @inherit/@use call (for error messages)
 * @returns Map of parameter names to their bound values
 * @throws MissingParamError if a required parameter is not provided
 * @throws UnknownParamError if an unknown parameter is provided
 * @throws ParamTypeMismatchError if a parameter value has the wrong type
 *
 * @internal Used by the resolver and the browser compiler.
 */
export function bindParams(
  args: ParamArgument[] | undefined,
  defs: ParamDefinition[] | undefined,
  templatePath: string,
  callLocation?: SourceLocation
): Map<string, Value> {
  const result = new Map<string, Value>();

  // If no definitions, no params allowed
  if (!defs || defs.length === 0) {
    if (args && args.length > 0 && args[0] !== undefined) {
      throw new UnknownParamError(args[0].name, templatePath, [], { location: callLocation });
    }
    return result;
  }

  // Build a map of definitions for quick lookup
  const defMap = new Map<string, ParamDefinition>();
  for (const def of defs) {
    defMap.set(def.name, def);
  }

  // Process provided arguments
  const providedNames = new Set<string>();
  if (args) {
    for (const arg of args) {
      const def = defMap.get(arg.name);
      if (!def) {
        throw new UnknownParamError(
          arg.name,
          templatePath,
          defs.map((d) => d.name),
          { location: arg.loc }
        );
      }

      // Validate type
      validateParamType(arg.name, arg.value, def.paramType, arg.loc);

      result.set(arg.name, arg.value);
      providedNames.add(arg.name);
    }
  }

  // Check for missing required parameters and apply defaults
  for (const def of defs) {
    if (!providedNames.has(def.name)) {
      if (def.defaultValue !== undefined) {
        result.set(def.name, def.defaultValue);
      } else if (!def.optional) {
        throw new MissingParamError(def.name, templatePath, { location: callLocation });
      }
    }
  }

  return result;
}

/**
 * Convert a Value to a string for interpolation into text. The syntax tree of a
 * value, which holds file paths, is never printed.
 *
 * @throws ResolveError when the value holds a type name
 * @internal Used by the resolver.
 */
export function valueToText(value: Value): string {
  const typeName = findNodeOfType(value, 'TypeExpression');
  if (typeName) {
    throw new ResolveError(
      'A type name cannot be inserted into a text. Give a value.',
      typeName.loc
    );
  }
  return isTextContent(value) ? value.value : valueText(value);
}

/**
 * Matches `{{variable}}` and dotted `{{namespace.name}}` placeholders. Global,
 * so use it with `replace` or `matchAll`, which do not share `lastIndex`.
 */
export const TEMPLATE_VARIABLE_PATTERN = /\{\{([a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)*)\}\}/g;

/**
 * Interpolate template variables in a text string.
 *
 * @param text - Text containing {{variable}} placeholders
 * @param ctx - Template context with bound parameters
 * @returns Interpolated text
 * @throws UndefinedVariableError if a variable is used but not defined
 */
export function interpolateText(text: string, ctx: TemplateContext): string {
  return replaceVariables(text, ctx, false);
}

/** `keepUnknown` leaves a name without a value as it is written. */
function replaceVariables(text: string, ctx: TemplateContext, keepUnknown: boolean): string {
  return text.replaceAll(TEMPLATE_VARIABLE_PATTERN, (match, varName: string) =>
    variableText(match, varName, ctx, keepUnknown)
  );
}

/** The text which replaces one variable. */
function variableText(
  match: string,
  varName: string,
  ctx: TemplateContext,
  keepUnknown: boolean
): string {
  // Dotted names such as the runtime slot {{input.name}} are never compile time
  // variables, so they pass through untouched.
  if (varName.includes('.')) return match;
  const value = ctx.params.get(varName);
  if (value === undefined) {
    if (keepUnknown) return match;
    throw new UndefinedVariableError(varName, ctx.sourceFile);
  }
  return valueToText(value);
}

/** Where the argument of a parameter is written, when it was not left to its default. */
function placeOf(name: string, ctx: TemplateContext): SourceLocation | undefined {
  // As in `bindParams`, the last of a repeated argument is the one used
  return [...(ctx.args ?? [])].reverse().find((arg) => arg.name === name)?.loc;
}

/**
 * Fill a part, and remember where its variables were. A name without a value
 * stays, because filling the whole value already reports it when it must.
 */
function interpolatePart(part: TextPart, ctx: TemplateContext): TextPart {
  return replacedText(
    part,
    TEMPLATE_VARIABLE_PATTERN,
    (match, varName) => variableText(match, varName, ctx, true),
    (varName) => placeOf(varName, ctx)
  );
}

/**
 * Interpolate a text and the text of its parts, which findings are placed by.
 */
function interpolateTextNode(
  text: TextContent,
  ctx: TemplateContext,
  keepUnknown = false
): TextContent {
  const result = { ...text, value: replaceVariables(text.value, ctx, keepUnknown) };
  if (!isSourceLocation(text.loc)) return result;
  const parts = text.loc[TEXT_PARTS];
  if (parts) {
    result.loc = {
      ...text.loc,
      [TEXT_PARTS]: parts.map((part) => interpolatePart(part, ctx)),
    };
  } else {
    // A later join copies this part, so it has to know what was filled
    const filled = interpolatePart({ text: text.value, loc: text.loc }, ctx);
    if (filled.from) result.loc = { ...text.loc, [TEXT_PARTS]: [filled] };
  }
  return result;
}

/**
 * Fill the parts of the placed values below a node, as their values are filled.
 */
function interpolateNodeParts(node: ValueNode, ctx: TemplateContext): ValueNode {
  const fill = <T extends { value: ValueNode; defaultValue?: ValueNode }>(item: T): T => ({
    ...item,
    value: interpolateNodeParts(item.value, ctx),
    // The projected value omits field defaults, so fill each as a separate tree.
    ...(item.defaultValue
      ? { defaultValue: interpolateCanonicalValue(item.defaultValue, ctx) }
      : {}),
  });
  if (node.type === 'ObjectValueNode') return { ...node, fields: node.fields.map(fill) };
  if (node.type === 'ArrayValueNode') return { ...node, elements: node.elements.map(fill) };
  const parts = node.loc[TEXT_PARTS];
  if (!parts) return placeFilledScalar(node, ctx);
  const filled = parts.map((part) => interpolatePart(part, ctx));
  return { ...node, loc: { ...node.loc, [TEXT_PARTS]: filled } };
}

/** Remember what parameters filled in a string or a bare variable. */
function placeFilledScalar(node: ValueNode, ctx: TemplateContext): ValueNode {
  if (node.type === 'ScalarValueNode' && typeof node.value === 'string') {
    const filled = interpolatePart({ text: node.value, loc: node.loc }, ctx);
    return filled.from ? { ...node, loc: { ...node.loc, [TEXT_PARTS]: [filled] } } : node;
  }
  if (node.type !== 'TemplateValueNode') return node;
  const value = interpolateValue(valueNodeToValue(node), ctx);
  if (typeof value !== 'string') return node;
  const place = placeOf(node.name, ctx);
  if (place) {
    const part = { text: value, loc: place, reshaped: true };
    return { ...node, loc: { ...node.loc, [TEXT_PARTS]: [part] } };
  }
  if (!value.includes('\n')) return node;
  // The whole value is the parameter, so it has one place in the file
  return { ...node, loc: reshapedLocation(value, node.loc) };
}

/** Fill the placeholders of a canonical value. */
function interpolateCanonicalValue(node: ValueNode, ctx: TemplateContext): ValueNode {
  // The value is filled first, so a missing variable is reported as before
  const value = interpolateValue(valueNodeToValue(node), ctx);
  return reconcileValueNode(interpolateNodeParts(node, ctx), value);
}

/**
 * Interpolate a Value, resolving TemplateExpressions.
 */
function interpolateValue(value: Value, ctx: TemplateContext): Value {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  // Interpolate strings that might contain {{variable}} patterns
  if (typeof value === 'string') {
    return interpolateText(value, ctx);
  }

  if (Array.isArray(value)) {
    return value.map((v) => interpolateValue(v, ctx));
  }

  if (isTemplateExpression(value)) {
    const resolved = ctx.params.get(value.name);
    if (resolved === undefined) {
      throw new UndefinedVariableError(value.name, ctx.sourceFile, { location: value.loc });
    }
    return resolved;
  }

  if (isTextContent(value)) return interpolateTextNode(value, ctx);

  // TypeExpressions don't need interpolation
  if (isNodeOfType(value, 'TypeExpression')) return value;

  // Plain object - interpolate all values
  if (typeof value === 'object') {
    return interpolateObject(value, ctx);
  }

  return value;
}

/**
 * Interpolate the values of a plain object. In the body, the frontmatter and
 * the copies of files which a skill took from its SKILL.md, a `{{name}}` which
 * no parameter has stays as it is written.
 */
function interpolateObject(
  object: Record<string, Value>,
  ctx: TemplateContext
): Record<string, Value> {
  const fileValues = ctx.trustFileValues ? readFileValues(object) : undefined;
  const body = skillFileBody(object, fileValues);
  const fromFile = body !== undefined || fileValues !== undefined;
  const result: Record<string, Value> = {};
  for (const [key, value] of Object.entries(object)) {
    if (fileValues && isLeftToResolver(key, value, fileValues)) {
      result[key] = value;
    } else if (fromFile && key === 'resources' && Array.isArray(value)) {
      result[key] = value.map((resource) => fillResource(resource, ctx));
    } else if (key === 'content' && body) {
      result[key] = interpolateTextNode(body, ctx, true);
    } else if (key === '__referenceSources') {
      result[key] = interpolatePaths(value, ctx);
    } else {
      result[key] = fillFileValue(value, ownValue(fileValues, key), ctx);
    }
  }
  return fileValues ? { ...result, ...nextFileValues(object, fileValues, ctx) } : result;
}

/** What the next file which binds parameters has to know about a skill. */
function nextFileValues(
  object: Record<string, Value>,
  fileValues: Record<string, Value>,
  ctx: TemplateContext
): Record<string, Value> {
  const next = fillKnown(fileValues, ctx) as Record<string, Value>;
  for (const key of ['__rawFrontmatter', FILE_PATH_KEY, OTHER_FILES_KEY]) {
    if (Object.hasOwn(fileValues, key)) next[key] = fileValues[key]!;
  }
  return {
    [FILE_VALUES_KEY]: next,
    [BOUND_NAMES_KEY]: boundNames(object, ctx),
  };
}

/** The raw frontmatter is YAML, so the resolver fills it. It writes the other two keys. */
function isLeftToResolver(key: string, value: Value, fileValues: Record<string, Value>): boolean {
  if (key === '__rawFrontmatter') return value === fileValues[key];
  return key === FILE_VALUES_KEY || key === BOUND_NAMES_KEY;
}

/** The names of earlier files come first. Their values can use the names of this one. */
function boundNames(object: Record<string, Value>, ctx: TemplateContext): Value {
  const earlier = fillKnown(object[BOUND_NAMES_KEY] ?? [], ctx) as Value[];
  const added = Array.from(ctx.params, ([name, value]): Value => [name, valueToText(value)]);
  return [...earlier, ...added];
}

function readFileValues(object: Record<string, Value>): Record<string, Value> | undefined {
  const values = object[FILE_VALUES_KEY];
  return isPlainRecord(values) ? values : undefined;
}

function isPlainRecord(value: Value | undefined): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function ownValue(object: Record<string, Value> | undefined, key: string): Value | undefined {
  return object && Object.hasOwn(object, key) ? object[key] : undefined;
}

function isSameValue(value: Value, other: Value): boolean {
  return value === other || JSON.stringify(value) === JSON.stringify(other);
}

/**
 * Fill a value which a SKILL.md gave. A part which a .prs file added or changed
 * must know all its names.
 */
function fillFileValue(value: Value, original: Value | undefined, ctx: TemplateContext): Value {
  let filled: Value;
  if (original === undefined) {
    filled = interpolateValue(value, ctx);
  } else if (isSameValue(value, original)) {
    filled = fillKnown(value, ctx);
  } else if (Array.isArray(value) && Array.isArray(original)) {
    filled = value.map((item) =>
      fillFileValue(
        item,
        original.find((known) => isSameValue(item, known)),
        ctx
      )
    );
  } else if (isPlainRecord(value) && isPlainRecord(original) && !('type' in value)) {
    const entries = Object.entries(value).map(([key, item]): [string, Value] => {
      return [key, fillFileValue(item, ownValue(original, key), ctx)];
    });
    filled = Object.fromEntries(entries);
  } else {
    filled = interpolateValue(value, ctx);
  }
  return filled;
}

/** Fill the known names in every string of a value. */
function fillKnown(value: Value, ctx: TemplateContext): Value {
  let filled: Value = value;
  if (typeof value === 'string') {
    filled = replaceVariables(value, ctx, true);
  } else if (Array.isArray(value)) {
    filled = value.map((item) => fillKnown(item, ctx));
  } else if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, Value>);
    filled = Object.fromEntries(entries.map(([key, item]) => [key, fillKnown(item, ctx)]));
  }
  return filled;
}

/**
 * A resource file read from disk has an `origin`. It keeps a name without a
 * value. A resource written in a .prs file must know all its names.
 */
function fillResource(resource: Value, ctx: TemplateContext): Value {
  const fromDisk = typeof resource === 'object' && resource !== null && 'origin' in resource;
  return fromDisk ? fillKnown(resource, ctx) : interpolateValue(resource, ctx);
}

/** The body of a skill, when it was read from a SKILL.md or another skill file. */
function skillFileBody(
  object: Record<string, Value>,
  fileValues: Record<string, Value> | undefined
): TextContent | undefined {
  const content = object['content'];
  if (typeof content !== 'object' || content === null || !('loc' in content)) return undefined;
  const text = content as unknown as TextContent;
  if (text.type !== 'TextContent') return undefined;
  // What an @extend appended to the body is a part of its own
  const body = text.loc[TEXT_PARTS]?.[0] ?? { text: text.value, loc: text.loc };
  const isFileBody =
    fileValues?.['content'] === body.text && fileValues[FILE_PATH_KEY] === body.loc.file;
  return isFileBody || /(?:^|[/\\])SKILL\.md$/.test(text.loc.file) ? text : undefined;
}

/**
 * Fill the reference paths that are the keys of `__referenceSources`, as in `references`. Paths
 * which become equal keep the files of each of them, in their order.
 */
function interpolatePaths(sources: Value, ctx: TemplateContext): Value {
  const filled = new Map<string, Value>();
  for (const [key, files] of Object.entries(sources as Record<string, Value>)) {
    const path = interpolateText(key, ctx);
    const before = filled.get(path);
    filled.set(path, before === undefined ? files : [...new Set([before, files].flat())]);
  }
  return Object.fromEntries(filled);
}

/**
 * Interpolate block content.
 *
 * @internal Used by the resolver.
 */
export function interpolateContent(content: BlockContent, ctx: TemplateContext): BlockContent {
  switch (content.type) {
    case 'TextContent':
      return interpolateTextNode(content, ctx);

    case 'ObjectContent':
      return {
        ...content,
        properties: interpolateProperties(content.properties, ctx),
        listItems: content.listItems?.map((item) => interpolateValue(item, ctx)),
      };

    case 'ArrayContent':
      return {
        ...content,
        elements: content.elements.map((e) => interpolateValue(e, ctx)),
      };

    case 'MixedContent':
      return {
        ...content,
        text: content.text ? interpolateTextNode(content.text, ctx) : undefined,
        properties: interpolateProperties(content.properties, ctx),
        listItems: content.listItems?.map((item) => interpolateValue(item, ctx)),
      };
  }
}

/**
 * Interpolate object properties.
 */
function interpolateProperties(
  properties: Record<string, Value>,
  ctx: TemplateContext
): Record<string, Value> {
  const result: Record<string, Value> = {};
  for (const [key, value] of Object.entries(properties)) {
    result[key] = interpolateValue(value, ctx);
  }
  return result;
}

/**
 * Interpolate a block.
 */
function interpolateBlock(block: Block, ctx: TemplateContext): Block {
  const content = interpolateContent(block.content, ctx);
  return {
    ...block,
    content,
    canonicalBody: block.canonicalBody
      ? interpolateBlockBody(block.canonicalBody, content, ctx)
      : undefined,
  };
}

function interpolateBlockBody(
  body: BlockBody,
  content: BlockContent,
  ctx: TemplateContext
): BlockBody {
  const entries: BlockEntry[] = body.entries.map((entry) => {
    if (entry.type === 'TextEntry') {
      return { ...entry, text: interpolateText(entry.text, ctx) };
    }
    if (entry.type === 'FieldEntry') {
      return {
        ...entry,
        value: interpolateCanonicalValue(entry.value, ctx),
        ...(entry.defaultValue
          ? { defaultValue: interpolateCanonicalValue(entry.defaultValue, ctx) }
          : {}),
      };
    }
    if (entry.type === 'ListEntry') {
      return { ...entry, value: interpolateCanonicalValue(entry.value, ctx) };
    }
    return entry;
  });
  const text =
    content.type === 'TextContent'
      ? content
      : content.type === 'MixedContent'
        ? content.text
        : undefined;
  return createBlockBody(entries, body.loc, {
    projection: content.type,
    ...(text ? { text } : {}),
  });
}

/**
 * Interpolate the replacement carried by an @override operation.
 *
 * A block replacement has no separate legacy content, so the projection is
 * derived from the body itself.
 */
function interpolateOverrideReplacement(
  replacement: OverrideReplacement,
  ctx: TemplateContext
): OverrideReplacement {
  if (replacement.type === 'BlockReplacement') {
    return {
      ...replacement,
      body: interpolateBlockBody(replacement.body, blockBodyToContent(replacement.body), ctx),
    };
  }

  return {
    ...replacement,
    value: interpolateCanonicalValue(replacement.value, ctx),
  };
}

function interpolateOverride(override: OverrideBlock, ctx: TemplateContext): OverrideBlock {
  return {
    ...override,
    replacement: interpolateOverrideReplacement(override.replacement, ctx),
  };
}

/**
 * Interpolate the entire AST with template parameters.
 *
 * @param ast - The AST to interpolate
 * @param ctx - Template context with bound parameters
 * @returns A new AST with all template variables interpolated
 *
 * @internal Used by the resolver and the browser compiler.
 */
export function interpolateAST(ast: Program, ctx: TemplateContext): Program {
  // Skip if no params to interpolate
  if (ctx.params.size === 0) {
    return ast;
  }

  return {
    ...ast,
    // Interpolate meta fields (but not params definitions)
    meta: ast.meta
      ? {
          ...ast.meta,
          fields: interpolateProperties(ast.meta.fields, ctx),
          // Keep params as-is (they're definitions, not values to interpolate)
        }
      : undefined,
    // Interpolate blocks
    blocks: ast.blocks.map((b) => interpolateBlock(b, ctx)),
    // Interpolate override replacements
    overrides: ast.overrides?.map((override) => interpolateOverride(override, ctx)),
    // Interpolate extend blocks
    extends: ast.extends.map((extension) => {
      const content = interpolateContent(extension.content, ctx);
      return {
        ...extension,
        content,
        canonicalBody: extension.canonicalBody
          ? interpolateBlockBody(extension.canonicalBody, content, ctx)
          : undefined,
      };
    }),
  };
}
