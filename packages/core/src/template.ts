import { EQUAL_DEFINITIONS_KEY } from './equal-skills.js';
import { DEFINITION_BASES_KEY, definitionBases, type SkillLayerEntry } from './skill-layers.js';
import { isTextContent } from './utils/merge.js';
import { findNodeOfType, isNodeOfType } from './utils/content-nodes.js';
import { valueText } from './utils/plain-value.js';
import { plainWord } from './utils/shown-value.js';
import { isPlainObject } from './utils/index.js';
import { SEALED_BY_KEY, skillSeals } from './skill-seals.js';
import { FilledText } from './filled-text.js';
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
  ObjectContent,
  MixedContent,
  OverrideBlock,
  OverrideReplacement,
  TextContent,
  TemplateExpression,
  SourceLocation,
  ObjectFieldNode,
  ValueNode,
} from './types/index.js';
import { TEXT_PARTS, type TextEdit, type TextPart } from './types/source.js';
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
  /** Counts what the whole resolution fills. Without it, each call has its own count */
  filled?: FilledText;
}

/** The context with a count of what is filled. */
function counted(ctx: TemplateContext): TemplateContext {
  if (ctx.filled) return ctx;
  const { params, sourceFile, trustFileValues, args } = ctx;
  return { params, sourceFile, trustFileValues, args, filled: new FilledText() };
}

/**
 * The key of a skill with the texts which its `SKILL.md` replaced. Only the resolver writes it.
 *
 * @internal Shared with the resolver.
 */
export const REPLACED_TEXT_KEY = '__replacedText';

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
        const word = typeof value === 'string' ? plainWord(value) : undefined;
        const actual = word === undefined ? actualType : `"${word}"`;
        throw new ParamTypeMismatchError(paramName, expected, actual, { location });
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
  return replaceVariables(text, counted(ctx), false);
}

/** `keepUnknown` leaves a name without a value as it is written. */
function replaceVariables(text: string, ctx: TemplateContext, keepUnknown: boolean): string {
  return text.replaceAll(TEMPLATE_VARIABLE_PATTERN, (match, varName: string) =>
    variableText(match, varName, ctx, keepUnknown)
  );
}

function countFilled<T extends Value>(value: T, name: string, ctx: TemplateContext): T {
  ctx.filled?.add(value, name, ctx.sourceFile, placeOf(name, ctx));
  return value;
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
  return countFilled(valueToText(value), varName, ctx);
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
function interpolatePart(
  part: TextPart,
  ctx: TemplateContext,
  within?: readonly TextEdit[]
): TextPart {
  return replacedText(
    part,
    TEMPLATE_VARIABLE_PATTERN,
    (match, varName) => variableText(match, varName, ctx, true),
    (varName) => placeOf(varName, ctx),
    within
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

/** The body of a SKILL.md takes only the parameters which the file declares. */
function isSkillFile(path: unknown): boolean {
  return typeof path === 'string' && /(?:^|[/\\])SKILL\.md$/.test(path);
}

/**
 * Fill the parts of a SKILL.md body. Its own text stays as it is written, for example a `{{name}}` of
 * another template language. An argument of the skill and what an `@extend` appended are filled.
 */
function fillSkillFileParts(parts: readonly TextPart[], ctx: TemplateContext): TextPart[] {
  return parts.map((part, index) =>
    interpolatePart(part, ctx, index === 0 ? (part.from?.edits ?? []) : undefined)
  );
}

function fillSkillFileBody(text: TextContent, ctx: TemplateContext): TextContent {
  const parts = text.loc[TEXT_PARTS];
  if (!parts) return text;
  const filled = fillSkillFileParts(parts, ctx);
  const body = parts[0]!.text;
  const value = text.value.startsWith(body)
    ? filled[0]!.text + replaceVariables(text.value.slice(body.length), ctx, true)
    : replaceVariables(text.value, ctx, true);
  return { ...text, value, loc: { ...text.loc, [TEXT_PARTS]: filled } };
}

function isSkillFileBody({ name, value }: ObjectFieldNode): boolean {
  return name === 'content' && value.type === 'TextValueNode' && isSkillFile(value.loc.file);
}

function fillSkillFileNode(field: ObjectFieldNode, ctx: TemplateContext): ObjectFieldNode {
  const parts = field.value.loc[TEXT_PARTS];
  if (!parts) return field;
  const loc = { ...field.value.loc, [TEXT_PARTS]: fillSkillFileParts(parts, ctx) };
  return { ...field, value: { ...field.value, loc } };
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
    const fields = node.fields.map((field) => {
      if (!isSkill) return fill(field);
      if (RESOLVER_KEYS.has(field.name)) return field;
      return isSkillFileBody(field) ? fillSkillFileNode(field, ctx) : fill(field);
    });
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
    return countFilled(resolved, value.name, ctx);
  }

  if (isTextContent(value)) return interpolateTextNode(value, ctx);

  // TypeExpressions don't need interpolation
  if (isNodeOfType(value, 'TypeExpression')) return value;

  return interpolateFields(value, ctx);
}

/** The keys of a skill whose values only the resolvers write, and which have paths of the disk. */
const RESOLVER_KEYS: ReadonlySet<string> = new Set([
  EQUAL_DEFINITIONS_KEY,
  REPLACED_TEXT_KEY,
  SEALED_BY_KEY,
  DEFINITION_BASES_KEY,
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
  if (Object.hasOwn(skill, DEFINITION_BASES_KEY)) {
    result[DEFINITION_BASES_KEY] = skill[DEFINITION_BASES_KEY]!;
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
  const fill = (text: string): string => replaceVariables(text, ctx, true);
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
 * Interpolate the values of a plain object. In the body, the frontmatter and
 * the copies of files which a skill took from its SKILL.md, a `{{name}}` which
 * no parameter has stays as it is written.
 */
function interpolateFields(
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
      result[key] = isSkillFile(body.loc.file)
        ? fillSkillFileBody(body, ctx)
        : interpolateTextNode(body, ctx, true);
    } else if (key === '__referenceSources') {
      result[key] = interpolatePaths(value, ctx);
    } else {
      result[key] = fillFileValue(value, ownValue(fileValues, key), ctx);
    }
  }
  return fileValues ? { ...result, ...nextFileValues(object, result, fileValues, ctx) } : result;
}

/** The text of a skill file body, without what an `@extend` appended to it. */
function bodyText(content: Value | undefined): string | undefined {
  if (content === undefined || !isTextContent(content)) return undefined;
  return content.loc[TEXT_PARTS]?.[0]?.text ?? content.value;
}

/** What the next file which binds parameters has to know about a skill. */
function nextFileValues(
  object: Record<string, Value>,
  filled: Record<string, Value>,
  fileValues: Record<string, Value>,
  ctx: TemplateContext
): Record<string, Value> {
  const next = fillKnown(fileValues, ctx) as Record<string, Value>;
  for (const key of ['__rawFrontmatter', FILE_PATH_KEY, OTHER_FILES_KEY]) {
    if (Object.hasOwn(fileValues, key)) next[key] = fileValues[key]!;
  }
  if (isSkillFile(fileValues[FILE_PATH_KEY]) && Object.hasOwn(fileValues, 'content')) {
    const isUnchanged = bodyText(object['content']) === fileValues['content'];
    next['content'] = isUnchanged ? bodyText(filled['content'])! : fileValues['content']!;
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
  return isFileBody || isSkillFile(text.loc.file) ? text : undefined;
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
  return fillContent(content, counted(ctx), interpolateValue);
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

/** A content whose properties are skills, a text next to them or not. */
function hasProperties(content: BlockContent): content is ObjectContent | MixedContent {
  return content.type === 'ObjectContent' || content.type === 'MixedContent';
}

/** Whether a value holds a placeholder of one of the parameters. */
function usesParam(value: unknown, names: ReadonlySet<string>): boolean {
  if (typeof value === 'string') {
    return [...value.matchAll(TEMPLATE_VARIABLE_PATTERN)].some((match) => names.has(match[1]!));
  }
  if (isTemplateExpression(value)) return names.has(value.name);
  if (typeof value !== 'object' || value === null) return false;
  return Object.values(value).some((entry) => usesParam(entry, names));
}

/**
 * Record on a skill each property which an argument fills, so a policy judges the file which
 * gives the value.
 */
function recordArgumentValues(raw: Block, filled: Block, ctx: TemplateContext): Block {
  if (raw.name !== 'skills' || !ctx.args?.length) return filled;
  if (!hasProperties(raw.content) || !hasProperties(filled.content)) return filled;
  const written = raw.content.properties;
  const properties = Object.fromEntries(
    Object.entries(filled.content.properties).map(([name, skill]): [string, Value] => {
      const before = written[name];
      if (typeof before !== 'object' || before === null || Array.isArray(before)) {
        return [name, skill];
      }
      const own = skill as Record<string, Value>;
      const bases = definitionBases(own);
      const entries = ctx.args!.flatMap((arg) =>
        Object.entries(before)
          .filter(([key, value]) => !key.startsWith('__') && usesParam(value, new Set([arg.name])))
          .map(([property]): SkillLayerEntry => ({
            property,
            source: arg.loc.file,
            strategy: 'replace',
            action: 'replaced',
            ...(bases.length > 0 && { bases }),
            argument: true,
          }))
      );
      if (entries.length === 0) return [name, skill];
      const trace = Array.isArray(own['__layerTrace']) ? own['__layerTrace'] : [];
      return [name, { ...own, __layerTrace: [...trace, ...(entries as unknown as Value[])] }];
    })
  );
  return { ...filled, content: { ...filled.content, properties } };
}

/**
 * Interpolate the entire AST with template parameters.
 *
 * @param ast - The AST to interpolate
 * @param context - Template context with bound parameters
 * @returns A new AST with all template variables interpolated
 *
 * @internal Used by the resolver and the browser compiler.
 */
export function interpolateAST(ast: Program, context: TemplateContext): Program {
  // Skip if no params to interpolate
  if (context.params.size === 0) {
    return ast;
  }
  const ctx = counted(context);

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
    blocks: ast.blocks.map((b) => recordArgumentValues(b, interpolateBlock(b, ctx), ctx)),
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
