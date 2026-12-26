import { EQUAL_DEFINITIONS_KEY } from './equal-skills.js';
import { isTextContent } from './utils/merge.js';
import { findNodeOfType, isNodeOfType } from './utils/content-nodes.js';
import { valueText } from './utils/plain-value.js';
import { isPlainObject } from './utils/index.js';
import { SEALED_BY_KEY, skillSeals } from './skill-seals.js';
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
  /** The arguments which were written, so that a filled parameter keeps its place */
  args?: readonly ParamArgument[];
}

/**
 * The key of a skill with the texts which its `SKILL.md` replaced. Only the resolver writes it.
 *
 * @internal Shared with the resolver.
 */
export const REPLACED_TEXT_KEY = '__replacedText';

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
  return text.replaceAll(TEMPLATE_VARIABLE_PATTERN, (match, varName: string) =>
    variableText(match, varName, ctx)
  );
}

/** The text which replaces one variable. */
function variableText(match: string, varName: string, ctx: TemplateContext): string {
  // Dotted names such as the runtime slot {{input.name}} are never compile time
  // variables, so they pass through untouched.
  if (varName.includes('.')) return match;
  const value = ctx.params.get(varName);
  if (value === undefined) {
    throw new UndefinedVariableError(varName, ctx.sourceFile);
  }
  return valueToText(value);
}

/** Where the argument of a parameter is written, when it was not left to its default. */
function placeOf(name: string, ctx: TemplateContext): SourceLocation | undefined {
  // As in `bindParams`, the last of a repeated argument is the one used
  return [...(ctx.args ?? [])].reverse().find((arg) => arg.name === name)?.loc;
}

/** Fill a part, and remember where its variables were. */
function interpolatePart(part: TextPart, ctx: TemplateContext): TextPart {
  return replacedText(
    part,
    TEMPLATE_VARIABLE_PATTERN,
    (match, varName) => variableText(match, varName, ctx),
    (varName) => placeOf(varName, ctx)
  );
}

/**
 * Interpolate a text and the text of its parts, which findings are placed by.
 */
function interpolateTextNode(text: TextContent, ctx: TemplateContext): TextContent {
  const result = { ...text, value: interpolateText(text.value, ctx) };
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
function interpolateNodeParts(node: ValueNode, ctx: TemplateContext, isSkill = false): ValueNode {
  const fill = <T extends { value: ValueNode; defaultValue?: ValueNode }>(item: T): T => ({
    ...item,
    value: interpolateNodeParts(item.value, ctx),
    // The projected value omits field defaults, so fill each as a separate tree.
    ...(item.defaultValue
      ? { defaultValue: interpolateCanonicalValue(item.defaultValue, ctx) }
      : {}),
  });
  if (node.type === 'ObjectValueNode') {
    const fields = node.fields.map((field) =>
      isSkill && RESOLVER_KEYS.has(field.name) ? field : fill(field)
    );
    return { ...node, fields };
  }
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
function interpolateCanonicalValue(
  node: ValueNode,
  ctx: TemplateContext,
  isSkill = false
): ValueNode {
  // The value is filled first, so a missing variable is reported as before
  const fill = isSkill ? interpolateSkill : interpolateValue;
  const value = fill(valueNodeToValue(node), ctx);
  return reconcileValueNode(interpolateNodeParts(node, ctx, isSkill), value);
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

  return interpolateFields(value, ctx);
}

/** Interpolate all values of a plain object. */
function interpolateFields(
  value: Record<string, Value>,
  ctx: TemplateContext
): Record<string, Value> {
  const result: Record<string, Value> = {};
  for (const [key, val] of Object.entries(value)) {
    if (key === '__referenceSources') result[key] = interpolatePaths(val, ctx);
    else result[key] = interpolateValue(val, ctx);
  }
  return result;
}

/** The keys of a skill whose values only the resolvers write, and which have paths of the disk. */
const RESOLVER_KEYS: ReadonlySet<string> = new Set([
  EQUAL_DEFINITIONS_KEY,
  REPLACED_TEXT_KEY,
  SEALED_BY_KEY,
]);

/**
 * Interpolate one skill of a `@skills` block. The same keys elsewhere belong to the author.
 */
function interpolateSkill(value: Value, ctx: TemplateContext): Value {
  if (!isPlainObject(value) || isTextContent(value)) return interpolateValue(value, ctx);
  const skill = value as Record<string, Value>;
  const authored = Object.entries(skill).filter(([key]) => !RESOLVER_KEYS.has(key));
  const result = interpolateFields(Object.fromEntries(authored), ctx);
  if (Object.hasOwn(skill, EQUAL_DEFINITIONS_KEY)) {
    result[EQUAL_DEFINITIONS_KEY] = skill[EQUAL_DEFINITIONS_KEY]!;
  }
  if (Object.hasOwn(skill, REPLACED_TEXT_KEY)) {
    result[REPLACED_TEXT_KEY] = interpolateReplaced(skill[REPLACED_TEXT_KEY]!, ctx);
  }
  if (Object.hasOwn(skill, SEALED_BY_KEY)) {
    // The files are paths, so only what they seal is filled
    result[SEALED_BY_KEY] = skillSeals(skill).map(({ file, sealed }) => ({
      file,
      sealed: interpolateValue(sealed, ctx),
    })) as unknown as Value;
  }
  return result;
}

/**
 * Fill the texts which a `SKILL.md` replaced. They are not printed, so a variable without a value
 * stays as it is. The keys with a path of the disk are no texts.
 */
function interpolateReplaced(record: Value, ctx: TemplateContext): Record<string, Value> {
  const fill = (text: string): string =>
    text.replaceAll(TEMPLATE_VARIABLE_PATTERN, (match, varName: string) =>
      ctx.params.has(varName) ? variableText(match, varName, ctx) : match
    );
  const result = { ...(record as Record<string, Value>) };
  for (const [key, value] of Object.entries(result)) {
    if (key === 'file' || key === 'replacedFile') continue;
    if (typeof value === 'string') result[key] = fill(value);
    else if (Array.isArray(value)) {
      result[key] = value.map((text) => (typeof text === 'string' ? fill(text) : text));
    }
  }
  return result;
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
  return fillContent(content, ctx, interpolateValue);
}

/** Interpolate block content, and each of its properties with `fill`. */
function fillContent(
  content: BlockContent,
  ctx: TemplateContext,
  fill: typeof interpolateValue
): BlockContent {
  switch (content.type) {
    case 'TextContent':
      return interpolateTextNode(content, ctx);

    case 'ObjectContent':
      return {
        ...content,
        properties: interpolateProperties(content.properties, ctx, fill),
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
        properties: interpolateProperties(content.properties, ctx, fill),
        listItems: content.listItems?.map((item) => interpolateValue(item, ctx)),
      };
  }
}

/**
 * Interpolate object properties.
 */
function interpolateProperties(
  properties: Record<string, Value>,
  ctx: TemplateContext,
  fill = interpolateValue
): Record<string, Value> {
  const result: Record<string, Value> = {};
  for (const [key, value] of Object.entries(properties)) {
    result[key] = fill(value, ctx);
  }
  return result;
}

/**
 * Interpolate a block.
 */
function interpolateBlock(block: Block, ctx: TemplateContext): Block {
  const isSkills = block.name === 'skills';
  const fill = isSkills ? interpolateSkill : interpolateValue;
  const content = fillContent(block.content, ctx, fill);
  return {
    ...block,
    content,
    canonicalBody: block.canonicalBody
      ? interpolateBlockBody(block.canonicalBody, content, ctx, isSkills)
      : undefined,
  };
}

function interpolateBlockBody(
  body: BlockBody,
  content: BlockContent,
  ctx: TemplateContext,
  isSkills = false
): BlockBody {
  const entries: BlockEntry[] = body.entries.map((entry) => {
    if (entry.type === 'TextEntry') {
      return { ...entry, text: interpolateText(entry.text, ctx) };
    }
    if (entry.type === 'FieldEntry') {
      return {
        ...entry,
        value: interpolateCanonicalValue(entry.value, ctx, isSkills),
        ...(entry.defaultValue
          ? { defaultValue: interpolateCanonicalValue(entry.defaultValue, ctx, isSkills) }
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
