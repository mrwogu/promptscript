import { readFile, readdir, access, lstat, realpath } from 'node:fs/promises';
import { basename, resolve, dirname, relative, isAbsolute, sep } from 'node:path';
import {
  isAlias,
  isCollection,
  isMap,
  isNode,
  isPair,
  isScalar,
  isSeq,
  parseDocument,
  stringify,
} from 'yaml';
import {
  describeYamlError,
  TEXT_PARTS,
  blockContentToBody,
  createValueNode,
  dedentText,
  findPositionKey,
  isGeneratedByPromptScript,
  reconcileBlockBody,
  replacedText,
  ResolveError,
  stripFrontmatterMarkerLines,
  stripLeadingHtmlMarker,
  TEMPLATE_VARIABLE_PATTERN,
  valueToText,
  BOUND_NAMES_KEY,
  FILE_PATH_KEY,
  FILE_VALUES_KEY,
  OTHER_FILES_KEY,
  valueNodeToValue,
  isTextContent,
  findNodeOfType,
  isNodeOfType,
  textField,
} from '@promptscript/core';
import type {
  Logger,
  Program,
  Block,
  MixedContent,
  BlockContent,
  ObjectContent,
  Value,
  TextContent,
  ParamDefinition,
  ParamType,
  SkillContractField,
  SourceLocation,
  BlockBody,
  ObjectFieldNode,
  ValueNode,
  TextCopy,
  TextPart,
} from '@promptscript/core';
import { isReservedKey, reservedKeyMessage } from './reserved-keys.js';
import {
  boundNamesReplacer,
  fillFrontmatter,
  fillTexts,
  FIXED_FIELDS,
  quotedPart,
  slicePart,
} from './skill-frontmatter-fill.js';
import { bodyLoc, makeObjectContent } from './ast-factory.js';
import { appendedContent, hasReplacedContent, withAppendedContent } from './extended-content.js';
import { agentPropsFromFrontmatter, commandPropsFromFrontmatter } from './markdown-frontmatter.js';
import {
  limitSkillResources,
  MAX_RESOURCE_COUNT,
  MAX_RESOURCE_SIZE,
  MAX_TOTAL_RESOURCE_SIZE,
} from './skill-resource-limits.js';

/**
 * A resource file discovered alongside a skill's SKILL.md.
 */
export interface SkillResource {
  /** Relative path from the skill directory (e.g. "data/colors.csv") */
  relativePath: string;
  /** File content (utf-8) */
  content: string;
  /** Absolute source path used for dependency tracking */
  origin?: string;
  /** Whether the source file had executable mode bits set */
  executable?: boolean;
}

/**
 * Result of parsing a native SKILL.md file.
 *
 * @internal
 */
export interface ParsedSkillMd {
  name?: string;
  description?: string;
  content: string;
  params?: ParamDefinition[];
  inputs?: Record<string, SkillContractField>;
  outputs?: Record<string, SkillContractField>;
  references?: string[];
  scripts?: string[];
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
  rawFrontmatter?: string;
}

interface ParsedSkillFrontmatter {
  name?: string;
  description?: string;
  params?: ParamDefinition[];
  inputs?: Record<string, SkillContractField>;
  outputs?: Record<string, SkillContractField>;
  references?: string[];
  scripts?: string[];
  license?: string;
  compatibility?: string;
  metadata?: Record<string, string>;
  allowedTools?: string[];
}

interface ParsedYamlFrontmatter {
  fields: Record<string, unknown>;
  fieldLocations: ReadonlyMap<string, SourceLocation>;
  fieldItemLocations: ReadonlyMap<string, readonly SourceLocation[]>;
  fieldValueLocations: ReadonlyMap<string, ReadonlyMap<string, SourceLocation>>;
  blockLocations: ReadonlyMap<string, SourceLocation>;
  strings: ReadonlyMap<string, readonly FrontmatterString[]>;
}

const MAX_FRONTMATTER_BYTES = 256 * 1024;
const MAX_FRONTMATTER_NODES = 10_000;
const MAX_FRONTMATTER_DEPTH = 32;
const MAX_FRONTMATTER_COLLECTION_ITEMS = 2_000;
const MAX_FRONTMATTER_STRING_LENGTH = 64 * 1024;

/**
 * A parsed SKILL.md frontmatter block with source offsets preserved.
 *
 * @internal
 */
export interface SkillFrontmatterBlock {
  raw: string;
  body: string;
  location: SourceLocation;
  yamlLocation: SourceLocation;
}

/**
 * Source locations for fields declared in a SKILL.md frontmatter block.
 *
 * @internal
 */
export interface SkillFrontmatterLocations {
  frontmatter: SourceLocation;
  fields: ReadonlyMap<string, SourceLocation>;
  items: ReadonlyMap<string, readonly SourceLocation[]>;
  /** Where the text of each block scalar starts, on the line after its key. */
  blocks: ReadonlyMap<string, SourceLocation>;
  /** The strings below each top-level key, however deeply they are nested. */
  strings: ReadonlyMap<string, readonly FrontmatterString[]>;
}

/**
 * A string of the frontmatter and where it is written.
 *
 * @internal
 */
export interface FrontmatterString {
  value: string;
  loc: SourceLocation;
  /** The keys and list indexes from the top-level key down to the string. */
  path: readonly (string | number)[];
  /** Whether the lines of the value are lines of the file. */
  exact: boolean;
  /** Set on a value which skill parameters filled. */
  part?: TextPart;
}

const parsedSkillFrontmatterLocations = new WeakMap<ParsedSkillMd, SkillFrontmatterLocations>();

/**
 * Return source locations captured while parsing a SKILL.md frontmatter block.
 *
 * @internal
 */
export function getSkillFrontmatterLocations(
  parsed: ParsedSkillMd
): SkillFrontmatterLocations | undefined {
  return parsedSkillFrontmatterLocations.get(parsed);
}

const YAML_FRONTMATTER_OPTIONS = {
  version: '1.2' as const,
  schema: 'core' as const,
  strict: true,
  stringKeys: true,
  uniqueKeys: true,
  merge: false,
  resolveKnownTags: false,
};

/**
 * Parse a SKILL.md file extracting frontmatter and content.
 *
 * @param content - Raw SKILL.md file content
 * @param sourceFile - Optional source path used in resolver diagnostics
 * @returns Parsed skill metadata and content
 *
 * @internal
 */
export function parseSkillMd(content: string, sourceFile = '<skill>'): ParsedSkillMd {
  const frontmatter = extractSkillFrontmatter(content, sourceFile);

  if (frontmatter !== null) {
    // A SKILL.md that PromptScript generated carries a marker line in its
    // frontmatter. Drop it so re-ingesting the file does not carry a stale
    // marker (and its timestamp) into the next compilation output.
    const rawFrontmatter = stripFrontmatterMarkerLines(frontmatter.raw);
    const yamlFrontmatter = parseYamlFrontmatter(frontmatter, sourceFile);
    const parsed = parseFrontmatterFields(
      yamlFrontmatter.fields,
      sourceFile,
      frontmatter.location,
      yamlFrontmatter.fieldLocations,
      yamlFrontmatter.fieldItemLocations,
      yamlFrontmatter.fieldValueLocations
    );

    const bodyContent = dedentText(stripLeadingHtmlMarker(frontmatter.body));

    const result: ParsedSkillMd = {
      name: parsed.name,
      description: parsed.description,
      content: bodyContent,
      params: parsed.params,
      inputs: parsed.inputs,
      outputs: parsed.outputs,
      references: parsed.references,
      scripts: parsed.scripts,
      license: parsed.license,
      compatibility: parsed.compatibility,
      metadata: parsed.metadata,
      allowedTools: parsed.allowedTools,
      rawFrontmatter,
    };
    parsedSkillFrontmatterLocations.set(result, {
      frontmatter: frontmatter.location,
      fields: yamlFrontmatter.fieldLocations,
      items: yamlFrontmatter.fieldItemLocations,
      blocks: yamlFrontmatter.blockLocations,
      strings: yamlFrontmatter.strings,
    });
    return result;
  }

  return {
    content: dedentText(stripLeadingHtmlMarker(content)),
  };
}

/**
 * Derive a skill name from a file path by stripping the .md extension.
 *
 * @param filePath - Absolute or relative path to a .md file
 * @returns The filename without the .md extension
 *
 * @internal
 */
export function skillNameFromPath(filePath: string): string {
  return basename(filePath, '.md');
}

function findFrontmatterStart(lines: string[]): number {
  let index = 0;
  while (index < lines.length && (lines[index] ?? '').trim() === '') {
    index++;
  }
  return isFrontmatterDelimiter(lines[index], true) ? index : -1;
}

/**
 * Extract a SKILL.md frontmatter block using the same delimiter rules as the
 * parser and validator.
 *
 * @internal
 */
export function extractSkillFrontmatter(
  content: string,
  sourceFile = '<skill>'
): SkillFrontmatterBlock | null {
  const lines = content.split('\n');
  const frontmatterStart = findFrontmatterStart(lines);
  if (frontmatterStart < 0) return null;

  let frontmatterEnd = -1;
  for (let i = frontmatterStart + 1; i < lines.length; i++) {
    if (isFrontmatterDelimiter(lines[i])) {
      frontmatterEnd = i;
      break;
    }
  }
  if (frontmatterEnd <= frontmatterStart) return null;

  const lineStarts = getLineStartOffsets(content);
  const openingLineStart = lineStarts[frontmatterStart] ?? 0;
  const openingLine = lines[frontmatterStart] ?? '';
  const openingDelimiterOffset =
    frontmatterStart === 0 && openingLine.startsWith('\uFEFF')
      ? openingLineStart + 1
      : openingLineStart;
  const yamlOffset = lineStarts[frontmatterStart + 1] ?? content.length;
  const closingOffset = lineStarts[frontmatterEnd] ?? content.length;
  const bodyOffset = lineStarts[frontmatterEnd + 1] ?? content.length;
  const yamlEnd = removeLineEndingBefore(content, closingOffset, yamlOffset);

  return {
    raw: content.slice(yamlOffset, yamlEnd),
    body: content.slice(bodyOffset),
    location: locationAtOffset(content, openingDelimiterOffset, sourceFile),
    yamlLocation: locationAtOffset(content, yamlOffset, sourceFile),
  };
}

function removeLineEndingBefore(content: string, offset: number, minimum: number): number {
  let end = offset;
  if (end > minimum && content[end - 1] === '\n') end--;
  if (end > minimum && content[end - 1] === '\r') end--;
  return end;
}

function getLineStartOffsets(content: string): number[] {
  const lineStarts = [0];
  for (let index = 0; index < content.length; index++) {
    if (content[index] === '\n') lineStarts.push(index + 1);
  }
  return lineStarts;
}

function locationAtOffset(content: string, offset: number, sourceFile: string): SourceLocation {
  const boundedOffset = Math.max(0, Math.min(offset, content.length));
  const prefix = content.slice(0, boundedOffset);
  const lineBreaks = prefix.match(/\n/g)?.length ?? 0;
  const lastLineBreak = prefix.lastIndexOf('\n');
  const column = lastLineBreak < 0 ? boundedOffset + 1 : boundedOffset - lastLineBreak;

  return {
    file: sourceFile,
    line: lineBreaks + 1,
    column,
    offset: boundedOffset,
  };
}

function isFrontmatterDelimiter(line: string | undefined, allowBom = false): boolean {
  if (line === undefined) return false;
  const withoutCarriageReturn = line.endsWith('\r') ? line.slice(0, -1) : line;
  const candidate =
    allowBom && withoutCarriageReturn.startsWith('\uFEFF')
      ? withoutCarriageReturn.slice(1)
      : withoutCarriageReturn;
  return candidate.trimEnd() === '---';
}

function parseYamlFrontmatter(
  frontmatter: SkillFrontmatterBlock,
  sourceFile: string
): ParsedYamlFrontmatter {
  if (Buffer.byteLength(frontmatter.raw, 'utf8') > MAX_FRONTMATTER_BYTES) {
    throw frontmatterError(
      `frontmatter exceeds ${MAX_FRONTMATTER_BYTES} bytes`,
      sourceFile,
      frontmatter.location
    );
  }

  const document = parseDocument(frontmatter.raw, YAML_FRONTMATTER_OPTIONS);
  // The message of `yaml` quotes the broken line, which can hold a password
  const problem = (
    kind: string,
    error: { message: string; code: string; pos: [number, number] }
  ): never => {
    const location = getYamlLocation(frontmatter, sourceFile, error.pos[0]);
    const place = `at line ${location.line}, column ${location.column}`;
    const reason = describeYamlError({ message: error.message, code: error.code }, place);
    throw frontmatterError(`${kind}: ${reason}`, sourceFile, location);
  };
  if (document.errors.length > 0) problem('YAML parse error', document.errors[0]!);
  if (document.warnings.length > 0) {
    problem('YAML warning is not supported', document.warnings[0]!);
  }

  rejectUnsafeYamlNodes(document.contents, sourceFile, frontmatter);
  enforceFrontmatterLimits(document.contents, sourceFile, frontmatter);
  const {
    fields: fieldLocations,
    items: fieldItemLocations,
    values: fieldValueLocations,
    blocks: blockLocations,
    strings,
  } = getTopLevelFieldLocations(document.contents, sourceFile, frontmatter);

  let value: unknown;
  try {
    value = document.toJS({ maxAliasCount: 0 });
  } catch (error: unknown) {
    const reason = error instanceof Error ? describeYamlError(error) : String(error);
    throw frontmatterError(
      `YAML value resolution failed: ${reason}`,
      sourceFile,
      frontmatter.location
    );
  }

  if (document.contents === null) {
    return {
      fields: {},
      fieldLocations,
      fieldItemLocations,
      fieldValueLocations,
      blockLocations,
      strings: new Map(),
    };
  }
  if (!isRecord(value)) {
    throw frontmatterError(
      'top-level frontmatter value must be a YAML mapping',
      sourceFile,
      frontmatter.location
    );
  }

  return {
    fields: value,
    fieldLocations,
    fieldItemLocations,
    fieldValueLocations,
    blockLocations,
    strings,
  };
}

function getYamlLocation(
  frontmatter: SkillFrontmatterBlock,
  sourceFile: string,
  offset: number
): SourceLocation {
  const source = frontmatter.raw;
  const boundedOffset = Math.max(0, Math.min(offset, source.length));
  const prefix = source.slice(0, boundedOffset);
  const lineBreaks = prefix.match(/\n/g)?.length ?? 0;
  const lastLineBreak = prefix.lastIndexOf('\n');
  const column =
    lastLineBreak < 0
      ? frontmatter.yamlLocation.column + boundedOffset
      : boundedOffset - lastLineBreak;

  return {
    file: sourceFile,
    line: frontmatter.yamlLocation.line + lineBreaks,
    column,
    offset: (frontmatter.yamlLocation.offset ?? 0) + boundedOffset,
  };
}

function getTopLevelFieldLocations(
  node: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock
): {
  fields: ReadonlyMap<string, SourceLocation>;
  items: ReadonlyMap<string, readonly SourceLocation[]>;
  values: ReadonlyMap<string, ReadonlyMap<string, SourceLocation>>;
  blocks: ReadonlyMap<string, SourceLocation>;
  strings: ReadonlyMap<string, readonly FrontmatterString[]>;
} {
  const strings = new Map<string, readonly FrontmatterString[]>();
  const blockLocations = new Map<string, SourceLocation>();
  const fieldLocations = new Map<string, SourceLocation>();
  const fieldItemLocations = new Map<string, readonly SourceLocation[]>();
  const fieldValueLocations = new Map<string, ReadonlyMap<string, SourceLocation>>();
  if (!isCollection(node)) {
    return {
      fields: fieldLocations,
      items: fieldItemLocations,
      values: fieldValueLocations,
      blocks: blockLocations,
      strings,
    };
  }

  for (const item of node.items) {
    if (!isPair(item)) continue;
    const key = getScalarString(item.key);
    if (key === undefined) continue;

    const keyLocation = getNodeLocation(item.key, sourceFile, frontmatter);
    fieldLocations.set(key, keyLocation);
    strings.set(key, collectStrings(item.value, sourceFile, frontmatter, []));
    const block = getBlockTextLocation(item.value, sourceFile, frontmatter);
    if (block) blockLocations.set(key, block);
    if (isCollection(item.value)) {
      fieldItemLocations.set(
        key,
        item.value.items.map((value) => getNodeLocation(value, sourceFile, frontmatter))
      );
      fieldValueLocations.set(key, getNestedFieldLocations(item.value, sourceFile, frontmatter));
    }
  }

  return {
    fields: fieldLocations,
    items: fieldItemLocations,
    values: fieldValueLocations,
    blocks: blockLocations,
    strings,
  };
}

/** Collect the strings at or below a YAML node, in the order they are written. */
function collectStrings(
  node: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock,
  into: FrontmatterString[],
  path: FrontmatterString['path'] = []
): FrontmatterString[] {
  if (isCollection(node)) {
    node.items.forEach((item, index) => {
      const [step, value] = isPair(item) ? [getScalarString(item.key), item.value] : [index, item];
      collectStrings(value, sourceFile, frontmatter, into, [...path, step ?? index]);
    });
  } else if (isScalar(node) && typeof node.value === 'string') {
    const block = getBlockTextLocation(node, sourceFile, frontmatter);
    into.push({
      value: node.value,
      loc: block ?? getNodeLocation(node, sourceFile, frontmatter),
      path,
      // Only a `|` block keeps the lines as they are written
      exact: node.type === 'BLOCK_LITERAL' || !node.value.includes('\n'),
    });
  }
  return into;
}

/** Where the text of a `|` or `>` scalar starts: after its indentation, one line down. */
function getBlockTextLocation(
  node: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock
): SourceLocation | undefined {
  if (!isScalar(node) || !node.type?.startsWith('BLOCK_')) return undefined;
  const { line } = getNodeLocation(node, sourceFile, frontmatter);
  const text = frontmatter.raw.split('\n')[line - frontmatter.yamlLocation.line + 1] ?? '';
  return { file: sourceFile, line: line + 1, column: text.length - text.trimStart().length + 1 };
}

/**
 * Map the scalar keys of a nested YAML mapping to their value locations.
 */
function getNestedFieldLocations(
  collection: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock
): ReadonlyMap<string, SourceLocation> {
  const valueLocations = new Map<string, SourceLocation>();
  if (!isCollection(collection)) return valueLocations;

  for (const item of collection.items) {
    if (!isPair(item)) continue;
    const key = getScalarString(item.key);
    if (key === undefined) continue;
    valueLocations.set(key, getNodeLocation(item.value ?? item.key, sourceFile, frontmatter));
  }
  return valueLocations;
}

function getScalarString(node: unknown): string | undefined {
  if (!isNode(node) || !('value' in node)) return undefined;
  const value = node.value;
  return typeof value === 'string' ? value : undefined;
}

function getNodeLocation(
  node: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock
): SourceLocation {
  if (!isNode(node) || !('range' in node)) return frontmatter.location;
  const range = node.range;
  if (!Array.isArray(range) || typeof range[0] !== 'number') return frontmatter.location;
  return getYamlLocation(frontmatter, sourceFile, range[0]);
}

function rejectUnsafeYamlNodes(
  node: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock
): void {
  if (!isNode(node)) return;

  if (isAlias(node)) {
    throw frontmatterError(
      'YAML aliases are not allowed',
      sourceFile,
      getNodeLocation(node, sourceFile, frontmatter)
    );
  }
  if (node.tag !== undefined) {
    throw frontmatterError(
      'explicit YAML tags are not allowed',
      sourceFile,
      getNodeLocation(node, sourceFile, frontmatter)
    );
  }
  if ('anchor' in node && node.anchor !== undefined) {
    throw frontmatterError(
      'YAML anchors are not allowed',
      sourceFile,
      getNodeLocation(node, sourceFile, frontmatter)
    );
  }

  if (!isCollection(node)) return;
  for (const item of node.items) {
    if (isPair(item)) {
      rejectUnsafeYamlNodes(item.key, sourceFile, frontmatter);
      rejectUnsafeYamlNodes(item.value, sourceFile, frontmatter);
    } else {
      rejectUnsafeYamlNodes(item, sourceFile, frontmatter);
    }
  }
}

function enforceFrontmatterLimits(
  value: unknown,
  sourceFile: string,
  frontmatter: SkillFrontmatterBlock,
  depth = 0,
  state: { nodes: number } = { nodes: 0 }
): void {
  if (value === null) {
    state.nodes++;
    if (state.nodes > MAX_FRONTMATTER_NODES) {
      throw frontmatterError(
        `frontmatter contains more than ${MAX_FRONTMATTER_NODES} values`,
        sourceFile,
        frontmatter.location
      );
    }
    return;
  }
  if (!isNode(value)) return;

  const location = getNodeLocation(value, sourceFile, frontmatter);
  state.nodes++;
  if (state.nodes > MAX_FRONTMATTER_NODES) {
    throw frontmatterError(
      `frontmatter contains more than ${MAX_FRONTMATTER_NODES} values`,
      sourceFile,
      location
    );
  }
  if (depth > MAX_FRONTMATTER_DEPTH) {
    throw frontmatterError(
      `frontmatter nesting exceeds ${MAX_FRONTMATTER_DEPTH} levels`,
      sourceFile,
      location
    );
  }

  if ('value' in value && typeof value.value === 'string') {
    if (value.value.length > MAX_FRONTMATTER_STRING_LENGTH) {
      throw frontmatterError(
        `frontmatter string exceeds ${MAX_FRONTMATTER_STRING_LENGTH} characters`,
        sourceFile,
        location
      );
    }
    return;
  }

  if (!isCollection(value)) return;
  if (value.items.length > MAX_FRONTMATTER_COLLECTION_ITEMS) {
    const collectionName = isSeq(value) ? 'sequence' : 'mapping';
    throw frontmatterError(
      `frontmatter ${collectionName} exceeds ${MAX_FRONTMATTER_COLLECTION_ITEMS} ${
        isSeq(value) ? 'items' : 'entries'
      }`,
      sourceFile,
      location
    );
  }

  for (const item of value.items) {
    if (isPair(item)) {
      enforceFrontmatterLimits(item.key, sourceFile, frontmatter, depth + 1, state);
      enforceFrontmatterLimits(item.value, sourceFile, frontmatter, depth + 1, state);
    } else {
      enforceFrontmatterLimits(item, sourceFile, frontmatter, depth + 1, state);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function createSafeRecord<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

function frontmatterError(
  message: string,
  sourceFile: string,
  location: SourceLocation
): ResolveError {
  return new ResolveError(`Invalid YAML frontmatter: ${message}`, {
    ...location,
    file: sourceFile,
  });
}

/**
 * Parse supported frontmatter fields.
 *
 * Unknown fields are intentionally ignored after structural YAML validation.
 * They remain available through rawFrontmatter so formatter-specific metadata
 * can round-trip without making the resolver depend on every extension.
 */
function parseFrontmatterFields(
  fields: Record<string, unknown>,
  sourceFile: string,
  fallbackLocation: SourceLocation,
  fieldLocations: ReadonlyMap<string, SourceLocation>,
  fieldItemLocations: ReadonlyMap<string, readonly SourceLocation[]>,
  fieldValueLocations: ReadonlyMap<string, ReadonlyMap<string, SourceLocation>>
): ParsedSkillFrontmatter {
  const name = readOptionalString(
    fields,
    'name',
    sourceFile,
    getFieldLocation('name', fieldLocations, fallbackLocation)
  );
  const description = readOptionalString(
    fields,
    'description',
    sourceFile,
    getFieldLocation('description', fieldLocations, fallbackLocation)
  );
  const license = readOptionalString(
    fields,
    'license',
    sourceFile,
    getFieldLocation('license', fieldLocations, fallbackLocation)
  );
  const compatibility = readCompatibilityField(
    fields,
    sourceFile,
    getFieldLocation('compatibility', fieldLocations, fallbackLocation)
  );
  const params = parseParamsField(
    fields,
    sourceFile,
    getFieldLocation('params', fieldLocations, fallbackLocation)
  );
  const inputs = parseContractFieldsField(
    fields,
    'inputs',
    sourceFile,
    getFieldLocation('inputs', fieldLocations, fallbackLocation)
  );
  const outputs = parseContractFieldsField(
    fields,
    'outputs',
    sourceFile,
    getFieldLocation('outputs', fieldLocations, fallbackLocation)
  );
  const references = parsePathField(
    fields,
    'references',
    sourceFile,
    getFieldLocation('references', fieldLocations, fallbackLocation),
    fieldItemLocations.get('references')
  );
  const scripts = parsePathField(
    fields,
    'scripts',
    sourceFile,
    getFieldLocation('scripts', fieldLocations, fallbackLocation),
    fieldItemLocations.get('scripts')
  );
  const metadata = parseMetadataField(
    fields,
    sourceFile,
    getFieldLocation('metadata', fieldLocations, fallbackLocation),
    fieldValueLocations.get('metadata')
  );
  const allowedTools = parseAllowedToolsField(
    fields,
    sourceFile,
    getFieldLocation('allowed-tools', fieldLocations, fallbackLocation)
  );

  return {
    name,
    description,
    params,
    inputs,
    outputs,
    references,
    scripts,
    license,
    compatibility,
    metadata,
    allowedTools,
  };
}

function getFieldLocation(
  field: string,
  fieldLocations: ReadonlyMap<string, SourceLocation>,
  fallbackLocation: SourceLocation
): SourceLocation {
  return fieldLocations.get(field) ?? fallbackLocation;
}

function readOptionalString(
  fields: Record<string, unknown>,
  field: string,
  sourceFile: string,
  location: SourceLocation
): string | undefined {
  if (!Object.hasOwn(fields, field)) return undefined;
  const value = fields[field];
  if (typeof value !== 'string') {
    throw frontmatterError(`field "${field}" must be a string`, sourceFile, location);
  }
  return value;
}

function readCompatibilityField(
  fields: Record<string, unknown>,
  sourceFile: string,
  location: SourceLocation
): string | undefined {
  if (!Object.hasOwn(fields, 'compatibility')) return undefined;
  const value = fields['compatibility'];
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((item) => typeof item === 'string')) {
    return value.join(', ');
  }
  throw frontmatterError(
    'field "compatibility" must be a string or a sequence of strings',
    sourceFile,
    location
  );
}

function parsePathField(
  fields: Record<string, unknown>,
  field: 'references' | 'scripts',
  sourceFile: string,
  location: SourceLocation,
  itemLocations: readonly SourceLocation[] = []
): string[] | undefined {
  if (!Object.hasOwn(fields, field)) return undefined;
  const value = fields[field];
  if (value === null) return [];
  if (!Array.isArray(value)) {
    throw frontmatterError(
      `field "${field}" must be a sequence of relative paths`,
      sourceFile,
      location
    );
  }

  return value.map((item, index) => {
    if (typeof item !== 'string') {
      throw frontmatterError(
        `field "${field}" item ${index + 1} must be a string`,
        sourceFile,
        itemLocations[index] ?? location
      );
    }
    const normalized = normalizeSafeRelativePath(item);
    return normalized ?? item;
  });
}

function assertParamName(name: string, sourceFile: string, location: SourceLocation): void {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
    throw frontmatterError(
      `parameter name "${name}" must be a valid identifier`,
      sourceFile,
      location
    );
  }
  if (isReservedKey(name)) throw new ResolveError(reservedKeyMessage(name), location);
}

function parseParamsField(
  fields: Record<string, unknown>,
  sourceFile: string,
  location: SourceLocation
): ParamDefinition[] | undefined {
  if (!Object.hasOwn(fields, 'params')) return undefined;
  const value = fields['params'];
  if (value === null) return [];
  if (!isRecord(value)) {
    throw frontmatterError(
      'field "params" must be a mapping of parameter names',
      sourceFile,
      location
    );
  }

  const params: ParamDefinition[] = [];
  for (const [name, definition] of Object.entries(value)) {
    assertParamName(name, sourceFile, location);
    if (!isRecord(definition)) {
      throw frontmatterError(`parameter "${name}" must be a mapping`, sourceFile, location);
    }

    const paramType = parseTypedFieldType(definition, `parameter "${name}"`, sourceFile, location);
    const hasDefault = Object.hasOwn(definition, 'default');
    const defaultValue = hasDefault
      ? parseTypedDefault(
          definition['default'],
          paramType,
          `parameter "${name}"`,
          sourceFile,
          location
        )
      : undefined;

    let resolvedType = paramType;
    if (paramType.kind === 'enum' && Object.hasOwn(definition, 'options')) {
      resolvedType = {
        kind: 'enum',
        options: readStringSequence(
          definition['options'],
          `parameter "${name}" options`,
          sourceFile,
          location
        ),
      };
    }

    params.push({
      type: 'ParamDefinition',
      name,
      paramType: resolvedType,
      optional: hasDefault,
      ...(hasDefault ? { defaultValue } : {}),
      loc: location,
    });
  }

  return params;
}

function parseContractFieldsField(
  fields: Record<string, unknown>,
  fieldName: 'inputs' | 'outputs',
  sourceFile: string,
  location: SourceLocation
): Record<string, SkillContractField> | undefined {
  if (!Object.hasOwn(fields, fieldName)) return undefined;
  const value = fields[fieldName];
  if (value === null) return createSafeRecord<SkillContractField>();
  if (!isRecord(value)) {
    throw frontmatterError(
      `field "${fieldName}" must be a mapping of fields`,
      sourceFile,
      location
    );
  }

  const result = createSafeRecord<SkillContractField>();
  for (const [name, definition] of Object.entries(value)) {
    if (!isRecord(definition)) {
      throw frontmatterError(
        `${fieldName} field "${name}" must be a mapping`,
        sourceFile,
        location
      );
    }

    const type = parseContractType(
      definition,
      `${fieldName} field "${name}"`,
      sourceFile,
      location
    );
    const description =
      readOptionalStringFromRecord(
        definition,
        'description',
        `${fieldName} field "${name}"`,
        sourceFile,
        location
      ) ?? '';
    const contract: SkillContractField = { description, type };

    if (Object.hasOwn(definition, 'options')) {
      contract.options = readStringSequence(
        definition['options'],
        `${fieldName} field "${name}" options`,
        sourceFile,
        location
      );
    }
    if (Object.hasOwn(definition, 'default')) {
      contract.default = parseTypedDefault(
        definition['default'],
        type,
        `${fieldName} field "${name}"`,
        sourceFile,
        location
      );
    }
    result[name] = contract;
  }

  return result;
}

function parseTypedFieldType(
  definition: Record<string, unknown>,
  context: string,
  sourceFile: string,
  location: SourceLocation
): ParamType {
  if (!Object.hasOwn(definition, 'type')) {
    return { kind: 'string' };
  }
  const value = definition['type'];
  if (typeof value !== 'string' || !['string', 'number', 'boolean', 'enum'].includes(value)) {
    throw frontmatterError(
      `${context} type must be string, number, boolean, or enum`,
      sourceFile,
      location
    );
  }
  if (value === 'enum') return { kind: 'enum', options: [] };
  return { kind: value as 'string' | 'number' | 'boolean' };
}

function parseContractType(
  definition: Record<string, unknown>,
  context: string,
  sourceFile: string,
  location: SourceLocation
): SkillContractField['type'] {
  if (!Object.hasOwn(definition, 'type')) return 'string';
  const value = definition['type'];
  if (typeof value !== 'string' || !['string', 'number', 'boolean', 'enum'].includes(value)) {
    throw frontmatterError(
      `${context} type must be string, number, boolean, or enum`,
      sourceFile,
      location
    );
  }
  return value as SkillContractField['type'];
}

function parseTypedDefault(
  value: unknown,
  type: ParamType | SkillContractField['type'],
  context: string,
  sourceFile: string,
  location: SourceLocation
): Value {
  const kind = typeof type === 'string' ? type : type.kind;
  if (value === null) return null;

  switch (kind) {
    case 'string':
      if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
        return String(value);
      }
      return toPromptValue(value, context, sourceFile, location);
    case 'number': {
      const numberValue =
        typeof value === 'number'
          ? value
          : typeof value === 'string' && value.trim().length > 0
            ? Number(value)
            : NaN;
      if (!Number.isFinite(numberValue)) {
        throw frontmatterError(`${context} default must be a finite number`, sourceFile, location);
      }
      return numberValue;
    }
    case 'boolean':
      if (typeof value === 'boolean') return value;
      if (value === 'true') return true;
      if (value === 'false') return false;
      throw frontmatterError(`${context} default must be a boolean`, sourceFile, location);
    case 'enum':
      if (typeof value !== 'string') {
        throw frontmatterError(`${context} default must be a string`, sourceFile, location);
      }
      return value;
  }
}

function toPromptValue(
  value: unknown,
  context: string,
  sourceFile: string,
  location: SourceLocation
): Value {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toPromptValue(item, context, sourceFile, location));
  }
  if (isRecord(value)) {
    const result = createSafeRecord<Value>();
    for (const [key, item] of Object.entries(value)) {
      const reserved = key === 'loc' ? findPositionKey(item) : undefined;
      if (reserved !== undefined) {
        throw frontmatterError(
          `${context} default: the key "${reserved}" under "loc" is reserved for source positions. ` +
            'Rename the key.',
          sourceFile,
          location
        );
      }
      result[key] = toPromptValue(item, context, sourceFile, location);
    }
    return result;
  }
  throw frontmatterError(`${context} default contains an unsupported value`, sourceFile, location);
}

function readStringSequence(
  value: unknown,
  context: string,
  sourceFile: string,
  location: SourceLocation
): string[] {
  if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
    throw frontmatterError(`${context} must be a sequence of strings`, sourceFile, location);
  }
  return value.map((item) => item as string);
}

function readOptionalStringFromRecord(
  record: Record<string, unknown>,
  field: string,
  context: string,
  sourceFile: string,
  location: SourceLocation
): string | undefined {
  if (!Object.hasOwn(record, field)) return undefined;
  const value = record[field];
  if (typeof value !== 'string') {
    throw frontmatterError(`${context} ${field} must be a string`, sourceFile, location);
  }
  return value;
}

function parseMetadataField(
  fields: Record<string, unknown>,
  sourceFile: string,
  location: SourceLocation,
  valueLocations: ReadonlyMap<string, SourceLocation> | undefined
): Record<string, string> | undefined {
  if (!Object.hasOwn(fields, 'metadata')) return undefined;
  const value = fields['metadata'];
  if (!isRecord(value)) {
    throw frontmatterError('field "metadata" must be a mapping', sourceFile, location);
  }

  const metadata = createSafeRecord<string>();
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string') {
      throw frontmatterError(
        `metadata value "${key}" must be a string; quote scalar values (for example, 16 as "16")`,
        sourceFile,
        valueLocations?.get(key) ?? location
      );
    }
    metadata[key] = item;
  }
  return metadata;
}

function parseAllowedToolsField(
  fields: Record<string, unknown>,
  sourceFile: string,
  location: SourceLocation
): string[] | undefined {
  if (!Object.hasOwn(fields, 'allowed-tools')) return undefined;
  const value = fields['allowed-tools'];
  if (value === null) return [];
  if (typeof value === 'string') {
    return value.split(/\s+/).filter((item) => item.length > 0);
  }
  return readStringSequence(value, 'field "allowed-tools"', sourceFile, location);
}

function normalizeSafeRelativePath(value: string): string | undefined {
  if (value.length === 0 || value.includes('\0')) return undefined;
  const portable = value.replace(/\\/g, '/');
  if (portable.startsWith('/') || /^[A-Za-z]:/.test(portable)) return undefined;

  const segments = portable.split('/');
  const normalized: string[] = [];
  for (const segment of segments) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') return undefined;
    normalized.push(segment);
  }
  return normalized.length > 0 ? normalized.join('/') : undefined;
}

function isSafeRelativePath(relPath: string): boolean {
  return normalizeSafeRelativePath(relPath) !== undefined;
}

/**
 * Interpolate skill content with parameter values.
 *
 * Binds provided arguments and defaults to {{variable}} placeholders
 * in the skill content string.
 *
 * @param content - Skill content with {{variable}} placeholders
 * @param params - Parameter definitions from SKILL.md frontmatter
 * @param args - Argument values provided at the call site
 * @returns Interpolated content string
 *
 * @internal
 */
export function interpolateSkillContent(
  content: string,
  params: ParamDefinition[] | undefined,
  args: Record<string, Value>,
  how: SkillInterpolation = {}
): string {
  if (!params || params.length === 0) {
    return content;
  }

  return content.replaceAll(SKILL_VARIABLE_PATTERN, skillReplacer(params, args, how));
}

/** The text which replaces each parameter of a skill. */
function skillReplacer(
  params: ParamDefinition[],
  args: Record<string, Value>,
  { skill, deferred = false, composedIn }: SkillInterpolation
): (match: string, name: string) => string {
  // Build bound values map: args override defaults
  const bound = new Map<string, Value>();
  for (const param of params) {
    const argValue = args[param.name];
    if (argValue !== undefined) {
      bound.set(param.name, argValue);
    } else if (param.defaultValue !== undefined) {
      bound.set(param.name, param.defaultValue);
    } else if (!param.optional) {
      const owner = skill ? ` of skill '${skill}'` : '';
      const extension = `@extend skills.${skill ?? '<name>'} { ${param.name}: "..." }`;
      const where = composedIn ? ` in ${composedIn}` : '';
      throw new ResolveError(
        `Missing required skill parameter: ${param.name}${owner}. Give it a value in @skills ` +
          `or with ${extension}${where}, or add a default in ${basename(param.loc.file)}.`,
        param.loc
      );
    }
  }

  // Dotted names such as the runtime slot {{input.name}} are never skill
  // parameters, so they pass through untouched.
  return (match, varName) => {
    if (varName.includes('.')) return match;
    const value = bound.get(varName);
    if (value === undefined) {
      return match;
    }
    const template = deferred ? undefined : findNodeOfType(value, 'TemplateExpression');
    if (template) {
      throw new ResolveError(
        `Nothing fills {{${template.name}}}, the value of skill parameter '${varName}'.`,
        template.loc
      );
    }
    return valueToText(value);
  };
}

const SKILL_VARIABLE_PATTERN = /\{\{(\w+(?:\.\w+)*)\}\}/g;

/** Fills a text of a skill file, and remembers where its parameters were. */
type PartFill = (part: TextPart) => TextPart;

/**
 * Fill with the arguments of a skill, then with the parameters of the files
 * through which it came. A missing argument is reported also when no text uses it.
 */
function skillPartFill(
  skill: Record<string, Value>,
  params: ParamDefinition[] | undefined,
  args: Record<string, Value>,
  how: SkillInterpolation,
  placeOfArgument: ArgumentPlace
): PartFill {
  const own = params?.length ? skillReplacer(params, args, how) : undefined;
  // A default is no argument, so it stays with SKILL.md
  const placeOf = (name: string): SourceLocation | TextPart | undefined =>
    params?.some((param) => param.name === name) && Object.hasOwn(args, name)
      ? placeOfArgument(name)
      : undefined;
  const bound = boundNamesReplacer(skill);
  return (part) => {
    const filled = own ? replacedText(part, SKILL_VARIABLE_PATTERN, own, placeOf) : part;
    return replacedText(filled, TEMPLATE_VARIABLE_PATTERN, bound);
  };
}

/** Where the argument of a skill parameter is written. */
type ArgumentPlace = (name: string) => SourceLocation | TextPart | undefined;

/** The arguments are read as {@link extractSkillArgs} reads them. */
function argumentPlace(valueNode: (key: string) => ValueNode | undefined): ArgumentPlace {
  return (name) => {
    const param = fieldValue(valueNode('params'), name);
    // A type name in `params` is no argument
    const value = param && param.type !== 'TypeExpressionValueNode' ? param : valueNode(name);
    const parts = value?.loc[TEXT_PARTS];
    // A text joined from several places has no single one, so it stays with SKILL.md
    if (parts && parts.length > 1) return undefined;
    return parts?.[0] ?? value?.loc;
  };
}

/** The frontmatter strings as the parameters fill them. */
function filledStrings(
  strings: SkillFrontmatterLocations['strings'],
  fill: PartFill
): SkillFrontmatterLocations['strings'] {
  const fillString = (string: FrontmatterString): FrontmatterString => {
    const { value, loc, exact } = string;
    const part = fill({ text: value, loc, reshaped: !exact });
    return part.from ? { ...string, value: part.text, part } : string;
  };
  return new Map(
    [...strings].map(([key, items]) => [key, FIXED_FIELDS.has(key) ? items : items.map(fillString)])
  );
}

/** How the SKILL.md parameters of one skill are being filled. */
export interface SkillInterpolation {
  /** Skill name, for error messages. */
  skill?: string;
  /** A file which uses this one can still fill a `{{template}}`. */
  deferred?: boolean;
  /** Where to write an `@extend` for the skill of a composed file. */
  composedIn?: string;
}

/**
 * The skill which an inline `@use` takes from a file: the one named after the
 * file, else the first one.
 *
 * @internal
 */
export function composedSkillName(names: readonly string[], filePath: string): string | undefined {
  const fileName = basename(filePath)
    .replace(/\.prs$/, '')
    .replace(/\.md$/, '');
  return names.find((name) => name === fileName) ?? names[0];
}

function pickedSkill(
  options: NativeSkillOptions | undefined,
  skills: Record<string, Value>,
  sourceFile: string
): string | undefined {
  return options?.composed ? composedSkillName(Object.keys(skills), sourceFile) : undefined;
}

/** The frontmatter values with text, which a .prs file can set in their place. */
const FILLED_KEYS = ['inputs', 'outputs', 'compatibility', 'metadata', 'allowedTools'] as const;
type FilledKey = (typeof FILLED_KEYS)[number] | 'description' | 'license';

/** Whether a value of a skill is still the one which its SKILL.md gave. */
function isFileValue(skill: Record<string, Value>, key: string): boolean {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  return (
    known !== undefined &&
    Object.hasOwn(known, key) &&
    JSON.stringify(known[key]) === JSON.stringify(skill[key])
  );
}

/** The file which gave a value of a skill, or gave it before a .prs file changed a part. */
function fileOfValue(skill: Record<string, Value>, key: string): string | undefined {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  if (!known || !Object.hasOwn(known, key)) return undefined;
  const others = known[OTHER_FILES_KEY] as Record<string, string> | undefined;
  return others?.[key] ?? (known[FILE_PATH_KEY] as string | undefined);
}

/**
 * Keep the values which the SKILL.md of a skill gave. Binding the parameters of
 * a file leaves their unknown `{{name}}`s to the skill. `before` is the skill as
 * the .prs files wrote it, and a value which it has is not from the file.
 *
 * @internal
 */
export function recordFileValues(
  skill: Record<string, Value>,
  file: string,
  before: Record<string, Value> = {},
  parts: ReadonlyMap<string, FilePart> = new Map()
): void {
  const values: Record<string, Value> = { [FILE_PATH_KEY]: file };
  const others: Record<string, Value> = {};
  const body = bodyOfFile(skill, file);
  if (body !== undefined) values['content'] = body;
  for (const key of [...FRONTMATTER_KEYS.map(([skillKey]) => skillKey), '__rawFrontmatter']) {
    if (!Object.hasOwn(skill, key)) continue;
    const isWritten = key !== '__rawFrontmatter' && before[key] === skill[key];
    const part = parts.get(key);
    if (part) {
      values[key] = part.filled;
      if (part.loc.file !== file) others[key] = part.loc.file;
    } else if (!isWritten || isFileValue(before, key)) {
      values[key] = skill[key]!;
    }
  }
  if (Object.keys(others).length > 0) values[OTHER_FILES_KEY] = others;
  skill[FILE_VALUES_KEY] = values;
}

/**
 * The text of the body of a skill, when it has the place of the body of a file. The texts which
 * an `@extend` appended to it are parts of their own.
 */
function bodyOfFile(skill: Record<string, Value>, file: string): string | undefined {
  const content = skill['content'] as unknown as TextContent | undefined;
  if (content?.type !== 'TextContent') return undefined;
  const parts = content.loc[TEXT_PARTS] ?? [];
  if (parts.length > 1 && !appendedContent(skill)) return undefined;
  const body = parts[0] ?? { text: content.value, loc: content.loc };
  return body.loc.file === file ? body.text : undefined;
}

/** The file which gave the frontmatter of a skill, and whether its body is unchanged. */
function recordedFile(
  skill: Record<string, Value>
): { path: string; hasBody: boolean } | undefined {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  const path = known?.[FILE_PATH_KEY];
  if (typeof path !== 'string') return undefined;
  const body = bodyOfFile(skill, path);
  return { path, hasBody: body !== undefined && known?.['content'] === body };
}

/** Parameters which put a `{{template}}` into the text of a SKILL.md. */
function templateParams(
  parsed: ParsedSkillMd,
  body: string,
  args: Record<string, Value>
): string[] {
  return (parsed.params ?? [])
    .map((param) => param.name)
    .filter(
      (name) => body.includes(`{{${name}}}`) && findNodeOfType(args[name]!, 'TemplateExpression')
    );
}

/** Whether a required parameter has no value, so far. */
function lacksArgument(
  params: ParamDefinition[] | undefined,
  args: Record<string, Value>
): boolean {
  return (params ?? []).some(
    (param) => !param.optional && param.defaultValue === undefined && args[param.name] === undefined
  );
}

/**
 * Extract skill argument values from a .prs skill object.
 * Arguments can be in a nested `params` object or as top-level properties.
 */
const SKILL_RESERVED_KEYS = new Set([
  'description',
  'content',
  'trigger',
  'userInvocable',
  'allowedTools',
  'disableModelInvocation',
  'context',
  'agent',
  'params',
  'type',
  'loc',
  'resources',
  'references',
  'scripts',
  'license',
  'compatibility',
  'metadata',
  'allowed-tools',
  // Written by the resolver, not an argument
  FILE_VALUES_KEY,
  OTHER_FILES_KEY,
  BOUND_NAMES_KEY,
  '__rawFrontmatter',
  '__baseSource',
  '__layerTrace',
  '__composedFrom',
  '__templateArgs',
]);

function extractSkillArgs(skillObj: Record<string, Value>): Record<string, Value> {
  const args: Record<string, Value> = {};

  // Check for params object (nested arguments)
  const paramsVal = skillObj['params'];
  if (paramsVal && typeof paramsVal === 'object' && !Array.isArray(paramsVal)) {
    const paramsObj = paramsVal as Record<string, Value>;
    for (const [key, value] of Object.entries(paramsObj)) {
      if (key !== 'type' && key !== 'loc' && !isNodeOfType(value, 'TypeExpression')) {
        args[key] = value;
      }
    }
  }

  // Also extract top-level non-reserved properties as potential args
  for (const [key, value] of Object.entries(skillObj)) {
    if (!SKILL_RESERVED_KEYS.has(key) && !(key in args) && !isNodeOfType(value, 'TypeExpression')) {
      args[key] = value;
    }
  }

  return args;
}

/** Files to skip when discovering skill resources. */
const SKIP_FILES = new Set([
  'SKILL.md',
  '.skillignore',
  '.DS_Store',
  'Thumbs.db',
  '.gitignore',
  '.gitkeep',
  '.npmrc',
  '.npmignore',
  '.env',
  '.env.local',
  '.env.production',
  '.editorconfig',
  '.prettierrc',
  '.prettierrc.json',
  '.prettierrc.yaml',
  '.prettierrc.yml',
  '.prettierignore',
  '.eslintrc',
  '.eslintrc.js',
  '.eslintrc.cjs',
  '.eslintrc.json',
  '.eslintrc.yaml',
  '.eslintrc.yml',
  'eslint.config.js',
  'eslint.config.cjs',
  'eslint.config.mjs',
  'eslint.base.config.cjs',
  '.release-please-manifest.json',
  'release-please-config.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'yarn.lock',
  'tsconfig.json',
  'tsconfig.base.json',
  'tsconfig.build.json',
  'tsconfig.spec.json',
  'jest.config.ts',
  'jest.config.js',
  'vitest.config.ts',
  'vitest.config.js',
  'vite.config.ts',
  'vite.config.js',
  'nx.json',
  'project.json',
  'package.json',
  'Makefile',
  'Dockerfile',
  'docker-compose.yml',
  'docker-compose.yaml',
  '.dockerignore',
  'LICENSE',
  'LICENSE.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'ROADMAP.md',
]);

/** Directory names to skip entirely. */
const SKIP_DIRS = new Set([
  'node_modules',
  '__pycache__',
  '.git',
  '.svn',
  '.github',
  '.husky',
  '.vscode',
  '.idea',
  '.verdaccio',
  '.nx',
  '.cache',
  '.turbo',
  'dist',
  'build',
  'out',
  'coverage',
  'tmp',
  '.tmp',
  'e2e',
  '__tests__',
  '__mocks__',
  '__fixtures__',
  'test',
  'tests',
  'spec',
  'fixtures',
]);

/**
 * Convert a simple gitignore-style glob pattern to a RegExp.
 *
 * Supports: `*` (any non-slash chars), `**` (any path), `?` (single char),
 * trailing `/` (directory match), and character classes `[abc]`.
 *
 * Patterns without a `/` match against the basename only.
 * Patterns with a `/` match against the full relative path.
 */
function globToRegex(pattern: string): { regex: RegExp; matchPath: boolean } {
  // If pattern ends with /, it matches directories (we match path prefixes)
  const isDirPattern = pattern.endsWith('/');
  const cleanPattern = isDirPattern ? pattern.slice(0, -1) : pattern;

  // Determine if pattern should match against full path or just basename
  const matchPath = cleanPattern.includes('/');

  let regexStr = '';
  let i = 0;
  while (i < cleanPattern.length) {
    const char = cleanPattern[i]!;
    if (char === '*') {
      if (cleanPattern[i + 1] === '*') {
        // ** matches any path segment(s)
        if (cleanPattern[i + 2] === '/') {
          regexStr += '(?:.+/)?';
          i += 3;
        } else {
          regexStr += '.*';
          i += 2;
        }
      } else {
        // * matches anything except /
        regexStr += '[^/]*';
        i++;
      }
    } else if (char === '?') {
      regexStr += '[^/]';
      i++;
    } else if (char === '[') {
      // Character class - pass through until ]
      const closeIdx = cleanPattern.indexOf(']', i + 1);
      if (closeIdx > i) {
        regexStr += cleanPattern.slice(i, closeIdx + 1);
        i = closeIdx + 1;
      } else {
        regexStr += '\\[';
        i++;
      }
    } else if ('.+^${}()|\\'.includes(char)) {
      regexStr += '\\' + char;
      i++;
    } else {
      regexStr += char;
      i++;
    }
  }

  if (isDirPattern) {
    // Directory pattern matches the dir name or anything under it
    return { regex: new RegExp(`^${regexStr}(?:/|$)`), matchPath: true };
  }

  return { regex: new RegExp(`^${regexStr}$`), matchPath };
}

/**
 * A compiled set of .skillignore rules for matching relative paths.
 */
interface SkillIgnoreRules {
  patterns: Array<{ regex: RegExp; matchPath: boolean; negated: boolean }>;
}

/**
 * Parse a .skillignore file content into compiled rules.
 * Format follows gitignore conventions:
 * - Lines starting with # are comments
 * - Empty lines are ignored
 * - Lines starting with ! are negation (re-include)
 * - Trailing / matches directories
 * - Patterns without / match basename; with / match full path
 */
function parseSkillIgnore(content: string): SkillIgnoreRules {
  const patterns: SkillIgnoreRules['patterns'] = [];

  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const negated = line.startsWith('!');
    const pattern = negated ? line.slice(1) : line;
    if (!pattern) continue;

    const { regex, matchPath } = globToRegex(pattern);
    patterns.push({ regex, matchPath, negated });
  }

  return { patterns };
}

/**
 * Check if a relative path is ignored by .skillignore rules.
 * Uses gitignore semantics: last matching pattern wins.
 */
function isIgnoredByRules(relPath: string, rules: SkillIgnoreRules): boolean {
  const basename = relPath.split('/').pop() ?? relPath;
  let ignored = false;

  for (const { regex, matchPath, negated } of rules.patterns) {
    const target = matchPath ? relPath : basename;
    if (regex.test(target)) {
      ignored = !negated;
    }
  }

  return ignored;
}

/**
 * Load and parse a .skillignore file from a skill directory.
 * Returns null if no .skillignore exists.
 */
async function loadSkillIgnore(skillDir: string): Promise<SkillIgnoreRules | null> {
  const ignorePath = resolve(skillDir, '.skillignore');
  try {
    const content = await readFile(ignorePath, 'utf-8');
    return parseSkillIgnore(content);
  } catch {
    return null;
  }
}

/**
 * Check if a skill name is safe (no path traversal characters).
 */
function isSafeSkillName(name: string): boolean {
  return !name.includes('..') && !name.includes('/') && !name.includes('\\');
}

/** No-op logger for when no logger is provided. */
const noopLogger: Logger = {
  verbose: () => {},
  debug: () => {},
  /* v8 ignore next 1 */
  warn: () => {},
};

/**
 * Discover resource files in a skill directory (everything except SKILL.md).
 * Skips symlinks, validates paths against traversal, enforces size/count limits,
 * and rejects binary files.
 *
 * @param skillDir - Absolute path to the skill directory
 * @param logger - Optional logger for reporting skipped files
 * @param excludedPaths - Absolute paths to skip before applying aggregate limits
 * @returns Array of resource files with relative paths and content
 */
export async function discoverSkillResources(
  skillDir: string,
  logger: Logger = noopLogger,
  excludedPaths: readonly string[] = []
): Promise<SkillResource[]> {
  // Load .skillignore rules if present
  const ignoreRules = await loadSkillIgnore(skillDir);

  const entries = await readdir(skillDir, { recursive: true, withFileTypes: true });
  const resources: SkillResource[] = [];
  let totalSize = 0;

  // Resolve the real path of the skill directory to compare against
  const realSkillDir = await realpath(skillDir);
  const excludedResourcePaths = new Set(excludedPaths.map((path) => resolve(path)));

  for (const entry of entries) {
    // Enforce aggregate count limit
    if (resources.length >= MAX_RESOURCE_COUNT) {
      logger.verbose(`Skill resource limit reached (${MAX_RESOURCE_COUNT} files) in ${skillDir}`);
      break;
    }

    if (!entry.isFile()) {
      // Skip known junk directories early (won't prevent readdir from listing them,
      // but their children will be filtered by path check below)
      if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
      continue;
    }
    // Skip symlinks reported by readdir
    if (entry.isSymbolicLink()) continue;

    if (SKIP_FILES.has(entry.name)) continue;

    const fullPath = resolve(entry.parentPath, entry.name);
    if (excludedResourcePaths.has(fullPath)) continue;
    const relPath = relative(skillDir, fullPath);

    // Use forward slashes for consistent pattern matching
    const relPathNormalized = relPath.split(sep).join('/');

    // Skip files inside skipped directories
    const pathSegments = relPath.split(sep);
    if (pathSegments.some((s) => SKIP_DIRS.has(s))) continue;

    // Apply .skillignore rules
    if (ignoreRules && isIgnoredByRules(relPathNormalized, ignoreRules)) {
      logger.debug(`Skipping resource ignored by .skillignore: ${relPath}`);
      continue;
    }

    // Validate no path traversal
    if (!isSafeRelativePath(relPath)) {
      logger.verbose(`Skipping resource with unsafe path: ${relPath}`);
      continue;
    }

    try {
      // Use lstat to detect symlinks (stat follows them, lstat does not)
      const fileStat = await lstat(fullPath);
      if (fileStat.isSymbolicLink()) {
        logger.verbose(`Skipping symlink resource: ${relPath}`);
        continue;
      }
      if (fileStat.size > MAX_RESOURCE_SIZE) {
        logger.verbose(`Skipping oversized resource (${fileStat.size} bytes): ${relPath}`);
        continue;
      }

      // Verify the resolved real path is still within the skill directory
      // This catches files inside symlinked directories
      const realFullPath = await realpath(fullPath);
      if (!isInside(realSkillDir, realFullPath) || realFullPath === realSkillDir) {
        logger.verbose(`Skipping resource outside skill directory: ${relPath}`);
        continue;
      }

      // Enforce aggregate size limit
      totalSize += fileStat.size;
      if (totalSize > MAX_TOTAL_RESOURCE_SIZE) {
        logger.verbose(
          `Skill total resource size limit reached (${MAX_TOTAL_RESOURCE_SIZE} bytes)`
        );
        break;
      }

      const content = await readFile(fullPath, 'utf-8');

      // Reject binary files: null bytes are a strong indicator of binary content
      if (content.includes('\0')) {
        logger.verbose(`Skipping binary resource: ${relPath}`);
        totalSize -= fileStat.size; // Don't count rejected files
        continue;
      }

      resources.push({ relativePath: relPath, content, origin: fullPath });
    } catch {
      // Skip files that can't be read (permissions, I/O errors)
      logger.verbose(`Skipping unreadable resource: ${relPath}`);
    }
  }

  return resources;
}

function getResourceFallbackLocation(
  basePath: string,
  frontmatterLocation: SourceLocation | undefined
): SourceLocation {
  return (
    frontmatterLocation ?? {
      file: resolve(basePath, 'SKILL.md'),
      line: 1,
      column: 1,
    }
  );
}

/**
 * Load reference files listed in a SKILL.md `references` frontmatter array.
 *
 * Validates each path against traversal attacks, enforces per-file and
 * aggregate size limits, and enforces the max resource count.
 *
 * @param references - Relative paths listed in the SKILL.md frontmatter
 * @param basePath - Absolute path to the skill directory (anchor for relative paths)
 * @param logger - Optional logger for warnings
 * @param frontmatterLocation - Frontmatter block location for diagnostics
 * @param itemLocations - Locations of individual reference entries
 * @returns Array of loaded SkillResource objects
 */
export async function resolveSkillReferences(
  references: string[],
  basePath: string,
  logger?: Logger,
  frontmatterLocation?: SourceLocation,
  itemLocations: readonly SourceLocation[] = []
): Promise<SkillResource[]> {
  const resources: SkillResource[] = [];
  let totalSize = 0;
  const fallbackLocation = getResourceFallbackLocation(basePath, frontmatterLocation);

  for (const [index, ref] of references.entries()) {
    const resourceLocation = itemLocations[index] ?? fallbackLocation;
    const normalizedRef = normalizeSafeRelativePath(ref);
    if (!normalizedRef) {
      throw new ResolveError(`Unsafe path in references: ${ref} - path traversal not allowed`, {
        ...resourceLocation,
      });
    }

    const fullPath = resolve(basePath, normalizedRef);

    let referenceStat;
    try {
      referenceStat = await lstat(fullPath);
    } catch {
      throw new ResolveError(`Reference file not found: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }
    if (referenceStat.isSymbolicLink()) {
      throw new ResolveError(`Unsafe symbolic link in references: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }

    let realBasePath: string;
    let realFullPath: string;
    try {
      [realBasePath, realFullPath] = await Promise.all([realpath(basePath), realpath(fullPath)]);
    } catch {
      throw new ResolveError(`Reference file not found: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }
    if (!isInside(realBasePath, realFullPath) || realBasePath === realFullPath) {
      throw new ResolveError(`Reference path escapes skill directory: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }

    let content: string;
    try {
      content = await readFile(fullPath, 'utf-8');
    } catch {
      throw new ResolveError(`Reference file not found: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }

    const size = Buffer.byteLength(content, 'utf-8');

    if (size > MAX_RESOURCE_SIZE) {
      throw new ResolveError(
        `Reference file exceeds ${MAX_RESOURCE_SIZE / 1_048_576}MB limit: ${normalizedRef}`,
        resourceLocation
      );
    }

    totalSize += size;
    if (totalSize > MAX_TOTAL_RESOURCE_SIZE) {
      throw new ResolveError(
        `Total reference size exceeds ${MAX_TOTAL_RESOURCE_SIZE / 1_048_576}MB limit for skill`,
        resourceLocation
      );
    }

    if (size === 0) {
      logger?.verbose(`Empty reference file: ${normalizedRef}`);
    }

    resources.push({ relativePath: normalizedRef, content, origin: fullPath });
  }

  // Deduplicate by basename - last occurrence wins (higher layer override)
  const byBasename = new Map<string, number>();
  for (let i = 0; i < resources.length; i++) {
    const bname = resources[i]!.relativePath.split('/').pop() ?? resources[i]!.relativePath;
    const prevIdx = byBasename.get(bname);
    if (prevIdx !== undefined) {
      logger?.verbose(`Reference ${bname} overridden — later layer's version wins`);
      // Mark previous for removal
      resources[prevIdx] = null as unknown as SkillResource;
    }
    byBasename.set(bname, i);
  }
  const deduplicated = resources.filter((r): r is SkillResource => r !== null);

  if (deduplicated.length > MAX_RESOURCE_COUNT) {
    throw new ResolveError(
      `Too many reference files (${deduplicated.length}, max ${MAX_RESOURCE_COUNT})`,
      fallbackLocation
    );
  }

  return deduplicated;
}

/**
 * Load script files listed in a SKILL.md `scripts` frontmatter array.
 *
 * Scripts are loaded under `scripts/<basename>` in the skill resource tree.
 * Source executable mode bits are recorded in the `SkillResource.executable`
 * field for downstream formatter propagation.
 *
 * @param scripts - Relative paths listed in the SKILL.md frontmatter
 * @param basePath - Absolute path to the skill directory
 * @param logger - Optional logger for warnings
 * @param frontmatterLocation - Frontmatter block location for diagnostics
 * @param itemLocations - Locations of individual script entries
 * @returns Array of loaded SkillResource objects with origin and executable metadata
 */
export async function resolveSkillScripts(
  scripts: string[],
  basePath: string,
  logger?: Logger,
  frontmatterLocation?: SourceLocation,
  itemLocations: readonly SourceLocation[] = []
): Promise<SkillResource[]> {
  const fallbackLocation = getResourceFallbackLocation(basePath, frontmatterLocation);
  if (scripts.length > MAX_RESOURCE_COUNT) {
    throw new ResolveError(`Too many script files (${scripts.length}, max ${MAX_RESOURCE_COUNT})`, {
      ...fallbackLocation,
    });
  }

  const resources: SkillResource[] = [];
  let totalSize = 0;
  const seenBasenames = new Set<string>();

  for (const [index, scriptPath] of scripts.entries()) {
    const resourceLocation = itemLocations[index] ?? fallbackLocation;
    const normalizedScriptPath = normalizeSafeRelativePath(scriptPath);
    if (!normalizedScriptPath) {
      throw new ResolveError(`Unsafe path in scripts: ${scriptPath} - path traversal not allowed`, {
        ...resourceLocation,
      });
    }

    const fullPath = resolve(basePath, normalizedScriptPath);
    const basenameStr = basename(normalizedScriptPath);

    // Reject duplicate basenames
    if (seenBasenames.has(basenameStr)) {
      throw new ResolveError(`Duplicate script basename: ${basenameStr}`, {
        ...resourceLocation,
      });
    }
    seenBasenames.add(basenameStr);

    let stat;
    try {
      stat = await lstat(fullPath);
    } catch {
      throw new ResolveError(`Script file not found: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }
    if (stat.isSymbolicLink()) {
      throw new ResolveError(`Unsafe symbolic link in scripts: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }

    let realBasePath: string;
    let realFullPath: string;
    try {
      [realBasePath, realFullPath] = await Promise.all([realpath(basePath), realpath(fullPath)]);
    } catch {
      throw new ResolveError(`Script file not found: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }
    if (!isInside(realBasePath, realFullPath) || realBasePath === realFullPath) {
      throw new ResolveError(`Script path escapes skill directory: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }

    let content: string;
    try {
      content = await readFile(fullPath, 'utf-8');
    } catch {
      throw new ResolveError(`Script file not found: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }

    // Check executable mode bits (any of user/group/other execute)
    const executable = Boolean(stat.mode & 0o111);

    const size = Buffer.byteLength(content, 'utf-8');

    if (size > MAX_RESOURCE_SIZE) {
      throw new ResolveError(
        `Script file exceeds ${MAX_RESOURCE_SIZE / 1_048_576}MB limit: ${normalizedScriptPath}`,
        resourceLocation
      );
    }

    totalSize += size;
    if (totalSize > MAX_TOTAL_RESOURCE_SIZE) {
      throw new ResolveError(
        `Total script size exceeds ${MAX_TOTAL_RESOURCE_SIZE / 1_048_576}MB limit for skill`,
        resourceLocation
      );
    }

    if (size === 0) {
      logger?.verbose(`Empty script file: ${scriptPath}`);
    }

    resources.push({
      relativePath: `scripts/${basenameStr}`,
      content,
      origin: fullPath,
      executable,
    });
  }

  return resources;
}

/**
 * Check if a file exists.
 */
async function fileExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Options for native skill resolution.
 */
export interface NativeSkillOptions {
  /**
   * Path to the universal directory for auto-discovering skills and commands.
   * When set, skills are discovered from `<universalDir>/skills/` and commands from `<universalDir>/commands/`.
   * Defaults to undefined (disabled). Typically set to `.agents`.
   */
  universalDir?: string;
  /**
   * Project root the universal directory sits in. Without it the root is
   * guessed as the parent of `localPath`, which only holds while `localPath`
   * is the `.promptscript` directory.
   */
  projectRoot?: string;
  /** Logger for reporting skipped files and resolution decisions. */
  logger?: Logger;
  /**
   * Add skills found in the skills directories that the file does not
   * declare. Defaults to true. The resolver turns it off for imported files,
   * so each found skill is added once, by the entry file, and two fragments
   * with `@skills` do not both carry it.
   */
  discoverUndeclared?: boolean;
  /**
   * Whether a SKILL.md is a generated copy that carries no marker, for example
   * one a generated files manifest lists. Such a file is never a source.
   */
  isGeneratedCopy?: (skillMdPath: string, content: string) => boolean;
  /** A file which uses this one can still give skill arguments. */
  deferParams?: boolean;
  /** The arguments of a `@use` or `@inherit` can still fill a `{{template}}`. */
  deferTemplates?: boolean;
  /** The file is composed with an inline `@use`, which takes one of its skills. */
  composed?: boolean;
  /**
   * Whether a SKILL.md in the universal directory is a copy that was generated
   * from another SKILL.md. It is read only when no other source has the skill.
   */
  isCopyOfSource?: (skillMdPath: string, content: string) => boolean;
  /**
   * Called with each SKILL.md that is read as the source of a skill. `takesAppendedText` tells
   * that an `@extend` appended a text which goes after the body of the file.
   */
  onSkillSource?: (skillMdPath: string, skillName: string, takesAppendedText?: boolean) => void;
  /** Called with each skill whose content is written in a `.prs` file. */
  onInlineSkill?: (skillName: string) => void;
}

/**
 * Resolve the directory the universal directory (`.agents`, ...) sits in.
 *
 * @param localPath - Base path for local discovery
 * @param projectRoot - Configured project root, when known
 * @returns Absolute path to search the universal directory under
 */
function universalRoot(localPath: string, projectRoot: string | undefined): string {
  return projectRoot ? resolve(projectRoot) : resolve(localPath, '..');
}

function isInside(root: string, candidate: string): boolean {
  const relation = relative(root, candidate);
  return (
    relation === '' ||
    (relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation))
  );
}

async function resolveUniversalDiscoveryDir(
  localPath: string,
  options: NativeSkillOptions,
  contentDir: 'skills' | 'commands' | 'agents'
): Promise<string | null> {
  const portableDir = options.universalDir?.replace(/\\/g, '/');
  if (!portableDir || portableDir.startsWith('/') || /^[a-zA-Z]:\//.test(portableDir)) {
    return null;
  }

  const segments = portableDir.split('/').filter((segment) => segment.length > 0);
  if (
    segments.length === 0 ||
    segments.some((segment) => segment === '..' || /^[a-zA-Z]:/.test(segment))
  ) {
    return null;
  }

  const root = universalRoot(localPath, options.projectRoot);
  const candidate = resolve(root, ...segments, contentDir);

  try {
    const [realRoot, realCandidate] = await Promise.all([realpath(root), realpath(candidate)]);
    return isInside(realRoot, realCandidate) ? realCandidate : null;
  } catch {
    return null;
  }
}

/**
 * Check whether a file is PromptScript compilation output.
 *
 * A universal directory such as `.agents/` doubles as a compile target, so
 * files found there may be output from an earlier run. Such files are never
 * valid sources: re-ingesting them would let generated formatting overwrite
 * the original definition.
 *
 * @param filePath - Absolute path to a candidate source file
 * @param isGeneratedCopy - Recognizes generated files without a marker
 * @returns True when the file is PromptScript output
 */
async function isGeneratedOutput(
  filePath: string,
  isGeneratedCopy: NativeSkillOptions['isGeneratedCopy']
): Promise<boolean> {
  try {
    return isGeneratedSkill(filePath, await readFile(filePath, 'utf-8'), isGeneratedCopy);
  } catch {
    return false;
  }
}

function isGeneratedSkill(
  filePath: string,
  content: string,
  isGeneratedCopy: NativeSkillOptions['isGeneratedCopy']
): boolean {
  return isGeneratedByPromptScript(content) || isGeneratedCopy?.(filePath, content) === true;
}

/** Whether a discovered SKILL.md is a copy of another source. */
async function isCopy(
  filePath: string,
  isCopyOfSource: NativeSkillOptions['isCopyOfSource']
): Promise<boolean> {
  if (!isCopyOfSource) return false;
  const content = await readFile(filePath, 'utf-8').catch(() => undefined);
  return content !== undefined && isCopyOfSource(filePath, content);
}

/** Whether a skill has no content, and no file which it was imported from. */
function isUnwritten(skill: Record<string, Value>): boolean {
  return skill['content'] === undefined && recordedFile(skill) === undefined;
}

/** Whether the content of a skill is written in a `.prs` file. */
function isWrittenInPrs(skill: Record<string, Value>): boolean {
  const content = skill['content'];
  if (content === undefined) return false;
  const file = (content as { loc?: { file?: unknown } } | null)?.loc?.file;
  return typeof file !== 'string' || file.endsWith('.prs');
}

/** Subdirectories that can hold a skill, or none when the directory cannot be read. */
async function skillSubdirectories(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isDirectory() && !SKIP_DIRS.has(entry.name))
      .map((entry) => entry.name)
      .filter(isSafeSkillName);
  } catch {
    return [];
  }
}

/**
 * Discover skill directories in a given base path, recursively.
 * Each subdirectory containing a SKILL.md is considered a skill.
 * The skill name is the immediate parent directory of SKILL.md.
 * Shallower skills take precedence over deeper ones with the same name.
 *
 * @param basePath - Absolute path to the skills directory (e.g. .promptscript/skills/)
 * @returns Map of skill name → absolute directory path
 */
async function discoverSkillDirs(
  basePath: string,
  isGeneratedCopy: NativeSkillOptions['isGeneratedCopy']
): Promise<Map<string, string>> {
  const result = new Map<string, string>();

  // BFS: process all entries at each depth level before going deeper
  const queue: Array<{ dir: string; depth: number }> = [{ dir: basePath, depth: 0 }];

  while (queue.length > 0) {
    const { dir, depth } = queue.shift()!;

    for (const name of await skillSubdirectories(dir)) {
      const subDir = resolve(dir, name);
      const skillMd = resolve(subDir, 'SKILL.md');
      const isSkill =
        (await fileExists(skillMd)) && !(await isGeneratedOutput(skillMd, isGeneratedCopy));
      // Shallower skills win — only set if not already discovered
      if (isSkill && !result.has(name)) result.set(name, subDir);

      // Queue subdirectories for later processing (but not too deep)
      if (depth < 3) {
        queue.push({ dir: subDir, depth: depth + 1 });
      }
    }
  }

  return result;
}

const CONTRACT_KEYS = ['inputs', 'outputs'] as const;

/** The files which give the values of a skill, for the warning about a difference. */
interface SkillValueSource {
  skillName: string;
  skillMdPath: string;
  /** The .prs value of a key. */
  prsValue: (key: string) => ValueNode | undefined;
}

/**
 * The .prs description, inputs and outputs win over the SKILL.md ones.
 * Formatters copy the raw SKILL.md frontmatter, so the values in it are
 * replaced too, and a warning names both files when they differ. A contract
 * that only the .prs file has is added.
 */
function rawFrontmatterWithPrsValues(
  parsed: ParsedSkillMd,
  rawFrontmatter: TextPart,
  skill: Record<string, Value>,
  source: SkillValueSource,
  logger: Logger
): FrontmatterUpdate {
  const values: Record<string, unknown> = {};

  const prsDescription = textField(skill['description']);
  if (
    prsDescription?.trim() &&
    !isFileValue(skill, 'description') &&
    parsed.description !== undefined &&
    parsed.description.trim() !== prsDescription.trim()
  ) {
    values['description'] = prsDescription;
  }

  const written = frontmatterValues(rawFrontmatter.text);
  const recorded = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  for (const key of CONTRACT_KEYS) {
    if (isFileValue(skill, key)) continue;
    // A field of the file can be unfilled, or filled with other arguments
    // The values of another skill file, for example from a registry, are no values of this one
    const known = fileOfValue(skill, key) === source.skillMdPath ? recorded?.[key] : undefined;
    const native = [parsed[key] ?? {}, (known ?? {}) as Record<string, unknown>];
    const contract = contractToWrite(skill[key], native, written[key]);
    if (contract !== undefined) values[key] = contract;
  }

  const files = new Map<string, FileValue>();
  for (const key of CONTRACT_KEYS) {
    const file = fileOfValue(skill, key);
    if (file !== undefined) files.set(key, { file, value: recorded?.[key] });
  }
  const update = { ...setFrontmatterValues(rawFrontmatter, values), files };
  // A contract that SKILL.md does not have replaces nothing.
  const replacedKeys = Object.keys(values).filter((key) => Object.hasOwn(written, key));
  warnReplacedKeys(replacedKeys, update.text, skill, source, logger);
  return update;
}

/** The contract to put in the frontmatter, or undefined when it stays as it is. */
function contractToWrite(
  prsValue: Value | undefined,
  nativeContracts: readonly Record<string, unknown>[],
  writtenValue: unknown
): Record<string, unknown> | undefined {
  const prsContract = contractFields(prsValue);
  if (prsContract === undefined) return undefined;
  const written = isRecord(writtenValue) ? writtenValue : {};
  const contract = mergeContract(prsContract, [...nativeContracts, written], written);
  return hasSameEntries(contract, written) ? undefined : contract;
}

function warnReplacedKeys(
  keys: readonly string[],
  updated: string,
  skill: Record<string, Value>,
  source: SkillValueSource,
  logger: Logger
): void {
  // The entry file resolves imported skills again; warn once per change.
  // Frontmatter of another SKILL.md says nothing about this one.
  const readBefore = [null, source.skillMdPath].includes(nativeSkillFile(skill));
  const previous = readBefore ? frontmatterValues(skill['__rawFrontmatter']) : {};
  const current = frontmatterValues(updated);
  for (const key of keys) {
    if (JSON.stringify(previous[key]) === JSON.stringify(current[key])) continue;
    const files = [...changedFiles(source.prsValue(key), previous[key], current[key])];
    const prsFiles = files.filter((file) => file.endsWith('.prs'));
    const named = prsFiles.length > 0 ? prsFiles : files;
    const file = named.length === 1 ? named[0]! : 'the .prs file';
    const verb = key === 'description' ? 'differs' : 'differ';
    // The SKILL.md of another layer can give the value, so no .prs file has it.
    const used = basename(file) === 'SKILL.md' ? `the ${key} from ${file}` : `the .prs ${key}`;
    logger.warn(
      `Skill '${source.skillName}': ${key} in ${file} ${verb} from ${source.skillMdPath}. ` +
        `Using ${used}.`
    );
  }
}

/** The files in which the changed parts of a value are written. */
function changedFiles(
  node: ValueNode | undefined,
  previous: unknown,
  current: unknown
): ReadonlySet<string> {
  const files = new Set<string>();
  if (!node || JSON.stringify(previous) === JSON.stringify(current)) return files;
  if (node.type === 'ObjectValueNode' && isRecord(current)) {
    const before = isRecord(previous) ? previous : {};
    for (const { name, value } of node.fields) {
      // Written by the merge of an @extend, not by the user.
      if (name === '__layerTrace') continue;
      for (const file of changedFiles(value, before[name], current[name])) files.add(file);
    }
  }
  if (files.size === 0) files.add(authoredFile(node));
  return files;
}

/** The file of a value. One read from SKILL.md is placed in the project, but written in that file. */
function authoredFile(node: ValueNode): string {
  const written = writtenLoc(node).file;
  return basename(written) === 'SKILL.md' ? written : node.loc.file;
}

function frontmatterValues(rawFrontmatter: unknown): Record<string, unknown> {
  if (typeof rawFrontmatter !== 'string') return {};
  const values: unknown = parseDocument(rawFrontmatter).toJS();
  return isRecord(values) ? values : {};
}

/** A replaced range of raw frontmatter. The offsets are the ones of the original text. */
interface FrontmatterEdit {
  key: string;
  start: number;
  end: number;
  text: string;
}

/** Raw frontmatter of a SKILL.md with the .prs values in it. */
interface FrontmatterUpdate {
  /** The text of SKILL.md with its parameters filled. */
  original: TextPart;
  text: string;
  /** Not set when the whole frontmatter was printed again. */
  edits?: readonly FrontmatterEdit[];
  /** The fields which a .prs file gave. */
  keys: readonly string[];
  /** The contracts which other skill files gave to the skill. */
  files: ReadonlyMap<string, FileValue>;
}

/** Raw frontmatter of a skill, and whether its file is one of the project. */
interface PlacedUpdate extends FrontmatterUpdate {
  isProjectFile: boolean;
}

/** An imported skill without a local file has the frontmatter of the import. */
function placedUpdate(
  update: FrontmatterUpdate,
  skillMdPath: string | null,
  isLocal: boolean
): PlacedUpdate {
  return { ...update, isProjectFile: isLocal && update.original.loc.file === skillMdPath };
}

/** What the canonical tree holds for a value in raw frontmatter. */
interface FrontmatterSource {
  text: TextPart;
  value: ValueNode;
}

/**
 * The parts of raw frontmatter in which .prs values replaced the ones of
 * SKILL.md. The new values are placed in the .prs file, and the text around
 * them where SKILL.md writes it.
 */
function rawFrontmatterParts(
  update: PlacedUpdate,
  source: (key: string) => FrontmatterSource | undefined
): TextPart[] | undefined {
  const { original, text, edits, keys } = update;
  if (keys.length === 0) return original.from && [original];

  const own = parseDocument(original.text).contents;
  const contents = parseDocument(text).contents;
  const parts: TextPart[] = [];
  let position = 0;
  let originalEnd = 0;
  const addFileText = (end: number, originalStart?: number): void => {
    // The lines of a text which was printed again are not the ones of the file
    const printed = { text: text.slice(position, end), loc: original.loc, reshaped: true };
    parts.push(edits ? slicePart(original, originalEnd, originalStart) : printed);
  };
  for (const range of edits ? editedRanges(edits) : printedRanges(contents, keys)) {
    addFileText(range.start, range.original?.start);
    const written = fieldPair(contents, range.key)?.value;
    parts.push(...writtenParts(range, update, written, own, source(range.key)));
    position = range.end;
    originalEnd = range.original?.end ?? 0;
  }
  addFileText(text.length);
  return parts;
}

/** A range of the new raw frontmatter which holds a value of a .prs file. */
interface WrittenRange {
  key: string;
  start: number;
  end: number;
  /** The range which it replaced. Not set when the frontmatter was printed again. */
  original?: { start: number; end: number };
}

function editedRanges(edits: readonly FrontmatterEdit[]): WrittenRange[] {
  let grown = 0;
  return edits.map(({ key, start, end, text }) => {
    const at = start + grown;
    grown += text.length - (end - start);
    return { key, start: at, end: at + text.length, original: { start, end } };
  });
}

/** The ranges of the fields `keys` in frontmatter which was printed again. */
function printedRanges(contents: unknown, keys: readonly string[]): WrittenRange[] {
  const items = isMap(contents) ? contents.items : [];
  return items.flatMap((pair) => {
    const key = getScalarString(pair.key);
    const start = isNode(pair.key) ? pair.key.range?.[0] : undefined;
    const end = isNode(pair.value) ? pair.value.range?.[1] : undefined;
    if (key === undefined || start === undefined || end === undefined) return [];
    return keys.includes(key) ? [{ key, start, end }] : [];
  });
}

/**
 * The parts of a written value. Each field of a contract has a part of its own,
 * and so has each text which the file itself has in the same place, so a finding
 * names the file which wrote the text.
 */
function writtenParts(
  { key, start, end, original: replaced }: WrittenRange,
  { original, text, files, isProjectFile }: PlacedUpdate,
  written: unknown,
  own: unknown,
  from: FrontmatterSource | undefined
): TextPart[] {
  const known = { node: from?.value, own: fieldPair(own, key)?.value, file: files.get(key) };
  const copies = copiedTexts(written, known, { loc: original.loc, isProjectFile });
  const within = (part: TextPart, at: number): TextPart => {
    const partEnd = at + part.text.length;
    const inside = copies.filter((copy) => copy.at >= at && copy.at < partEnd);
    return {
      ...part,
      copies: inside.map((copy) => ({ at: copy.at - at, length: copy.length, loc: copy.loc })),
    };
  };
  if (from && replaced && key === 'description') {
    return [within(quotedPart(from.text, text.slice(start, end)), start)];
  }

  const places = partPlaces(written, copies, from?.value, original.loc);
  const starts = [[start, places.value] as const, ...places.fields].filter(([at]) => at < end);
  return starts.map(([at, { loc, ownStart }], index) => {
    const partText = text.slice(at, starts[index + 1]?.[0] ?? end);
    const part =
      ownStart === undefined
        ? { text: partText, loc, reshaped: true }
        : partInFile(original, partText, ownStart);
    return within(part, at);
  });
}

/** Where a written value starts to hold the text of another place. */
function partPlaces(
  written: unknown,
  copies: readonly WrittenCopy[],
  node: ValueNode | undefined,
  fileLoc: SourceLocation
): { value: HeldPlace; fields: (readonly [number, HeldPlace])[] } {
  const loc = node ? (outsidePlace(node, fileLoc.file) ?? node.loc) : fileLoc;
  const fields = new Map<number, HeldPlace>();
  for (const pair of isMap(written) ? written.items : []) {
    const [start, end] = [pair.key, pair.value].map((item) => (isNode(item) ? item.range : null));
    if (!start || !end) continue;
    const field = fieldNode(node, getScalarString(pair.key) ?? '');
    const place = { loc: field ? fieldPlace(field, fileLoc.file) : loc };
    fields.set(start[0], place);
    // The texts which the file has too split the field
    const own = copies.filter(
      (copy) => copy.ownStart !== undefined && copy.at >= start[0] && copy.at < end[1]
    );
    for (const { at, length, loc: ownLoc, ownStart } of own) {
      fields.set(at, { loc: ownLoc, ownStart });
      fields.set(at + length, place);
    }
  }
  const sorted = [...fields].sort(([first], [second]) => first - second);
  return { value: { loc }, fields: sorted };
}

function fieldPair(map: unknown, name: string): { key: unknown; value: unknown } | undefined {
  return isMap(map) ? map.items.find((pair) => getScalarString(pair.key) === name) : undefined;
}

/** A text which stands for the one at `start` of the file text. */
function partInFile(original: TextPart, text: string, start: number): TextPart {
  const edits = [
    { at: 0, length: 0, sourceLength: start },
    { at: 0, length: text.length, sourceLength: 0 },
  ];
  return { text, loc: original.loc, from: { part: original, edits } };
}

/** The place of a field, or of the first one in it which is not in `file`. */
function fieldPlace(field: ObjectFieldNode, file: string): SourceLocation {
  return field.loc.file === file ? (outsidePlace(field.value, file) ?? field.loc) : field.loc;
}

/** The place of a value, or of the first field in it, which is not in `file`. */
function outsidePlace(node: ValueNode, file: string): SourceLocation | undefined {
  if (node.loc.file !== file) return node.loc;
  if (node.type !== 'ObjectValueNode') return undefined;
  for (const field of node.fields) {
    const loc = field.loc.file === file ? outsidePlace(field.value, file) : field.loc;
    if (loc) return loc;
  }
  return undefined;
}

/** A value which a skill file gave. */
interface FileValue {
  file: string;
  value: unknown;
}

/** What is known of a value in raw frontmatter. */
interface KnownValue {
  /** The value in the canonical tree. */
  node?: ValueNode;
  /** The YAML value which the skill file itself has in this place. */
  own: unknown;
  /** The value which another skill file gave, for example an import. */
  file?: FileValue;
}

/** Where a written text or name is held. */
interface HeldPlace {
  loc: SourceLocation;
  /** Where the raw frontmatter of the skill file itself has the text. */
  ownStart?: number;
}

type WrittenCopy = TextCopy & HeldPlace;

/** The skill file of raw frontmatter. */
type OwnFile = { loc: SourceLocation } & Pick<PlacedUpdate, 'isProjectFile'>;

/**
 * The ranges of a written value which repeat a text or a name held elsewhere.
 * One which the skill file itself has in the same place is held there. One
 * of which the place is not certain is no copy, so it is always scanned.
 */
function copiedTexts(written: unknown, known: KnownValue, ownFile: OwnFile): WrittenCopy[] {
  if (isMap(written)) {
    return written.items.flatMap((pair) => {
      const name = getScalarString(pair.key);
      if (name === undefined) return [];
      const key = copyOf(pair.key, namePlace(name, known, ownFile));
      return [...key, ...copiedTexts(pair.value, knownField(name, known), ownFile)];
    });
  }
  if (isSeq(written)) {
    const elements = known.node?.type === 'ArrayValueNode' ? known.node.elements : [];
    const ownItems = isSeq(known.own) ? known.own.items : [];
    return written.items.flatMap((item, index) =>
      copiedTexts(item, { node: elements[index]?.value, own: ownItems[index] }, ownFile)
    );
  }
  const text = getScalarString(written);
  return text === undefined ? [] : copyOf(written, textPlace(text, known, ownFile));
}

function copyOf(written: unknown, held: HeldPlace | undefined): WrittenCopy[] {
  const range = isNode(written) ? written.range : undefined;
  return range && held ? [{ at: range[0], length: range[1] - range[0], ...held }] : [];
}

function ownPlace(own: unknown, ownFile: OwnFile): HeldPlace {
  return { loc: ownFile.loc, ownStart: isNode(own) ? own.range?.[0] : undefined };
}

function textPlace(
  text: string,
  { node, own }: KnownValue,
  ownFile: OwnFile
): HeldPlace | undefined {
  if (getScalarString(own) === text) return ownPlace(own, ownFile);
  const isCopy = node && toFrontmatterValue(valueNodeToValue(node)) === text;
  return isCopy ? { loc: node.loc } : undefined;
}

function namePlace(
  name: string,
  { node, own, file }: KnownValue,
  ownFile: OwnFile
): HeldPlace | undefined {
  const field = fieldNode(node, name);
  const ownPair = fieldPair(own, name);
  if (ownPair) {
    // The project can write a name of an import too
    // The fields of an imported folder have the place of the folder
    const isOther = !ownFile.isProjectFile && field && !isInside(field.loc.file, ownFile.loc.file);
    return isOther ? undefined : ownPlace(ownPair.key, ownFile);
  }
  if (!field) return undefined;
  if (file?.file === field.loc.file) {
    return isRecord(file.value) && Object.hasOwn(file.value, name) ? { loc: field.loc } : undefined;
  }
  // A field which a merge made has the place of its value, and not of a name
  const isWritten = JSON.stringify(field.loc) !== JSON.stringify(field.value.loc);
  return isWritten && field.loc.file.endsWith('.prs') ? { loc: field.loc } : undefined;
}

function fieldNode(node: ValueNode | undefined, name: string): ObjectFieldNode | undefined {
  return node?.type === 'ObjectValueNode'
    ? node.fields.filter((field) => field.name === name).at(-1)
    : undefined;
}

/** What is known of a field. The options of a field can be the ones of its type. */
function knownField(name: string, { node, own, file }: KnownValue): KnownValue {
  const field = fieldNode(node, name)?.value;
  const type = name === 'options' && !field ? fieldNode(node, 'type')?.value : undefined;
  const options =
    type?.type === 'TypeExpressionValueNode' ? type.expression.constraints?.options : undefined;
  return {
    node: type && options ? createValueNode([...options] as Value[], type.loc) : field,
    own: fieldPair(own, name)?.value,
    ...(file && {
      file: { file: file.file, value: isRecord(file.value) ? file.value[name] : undefined },
    }),
  };
}

/** Whether a record is a text, type or template node and not a plain object. */
function isValueNode(value: Record<string, unknown>): boolean {
  return (
    isTextContent(value) ||
    isNodeOfType(value, 'TypeExpression') ||
    isNodeOfType(value, 'TemplateExpression')
  );
}

/** Convert a .prs value to plain data that can be written as YAML. */
function toFrontmatterValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(toFrontmatterValue);
  if (!isRecord(value)) return value;
  if (isTextContent(value)) return value.value;
  if (isNodeOfType(value, 'TemplateExpression')) return `{{${value.name}}}`;
  // A SKILL.md contract has no range type.
  if (isNodeOfType(value, 'TypeExpression')) {
    return value.kind === 'range' ? 'number' : value.kind;
  }

  const result = createSafeRecord<unknown>();
  for (const [key, item] of Object.entries(value)) {
    result[key] = toFrontmatterValue(item);
  }
  return result;
}

/**
 * The fields of a .prs contract as plain data, or undefined when the value is
 * not a contract. Then the SKILL.md one stays in the frontmatter.
 */
function contractFields(contract: unknown): Record<string, Record<string, unknown>> | undefined {
  if (!isRecord(contract) || isValueNode(contract)) return undefined;
  const fields = createSafeRecord<Record<string, unknown>>();
  for (const [name, field] of Object.entries(contract)) {
    if (!isRecord(field) || isValueNode(field)) return undefined;
    const plain = toFrontmatterValue(field) as Record<string, unknown>;
    const type = field['type'];
    if (isRecord(type) && isRecord(type['constraints']) && plain['options'] === undefined) {
      const options = type['constraints']['options'];
      if (options !== undefined) plain['options'] = toFrontmatterValue(options);
    }
    fields[name] = plain;
  }
  return fields;
}

const CONTRACT_FIELD_KEYS: ReadonlySet<string> = new Set([
  'description',
  'type',
  'options',
  'default',
]);

/** Compare two fields by the keys PromptScript reads, with their defaults. */
function isSameField(first: unknown, second: unknown): boolean {
  const comparable = (field: unknown): string => {
    if (!isRecord(field)) return '';
    const description = field['description'] ?? '';
    return JSON.stringify([
      typeof description === 'string' ? description.trim() : description,
      field['type'] ?? 'string',
      field['options'],
      Object.hasOwn(field, 'default') ? [field['default']] : [],
    ]);
  };
  return comparable(first) === comparable(second);
}

/** Compare the entries of two records. The order of the entries does not matter. */
function hasSameEntries(first: Record<string, unknown>, second: Record<string, unknown>): boolean {
  const names = Object.keys(first);
  return (
    names.length === Object.keys(second).length &&
    names.every(
      (name) =>
        Object.hasOwn(second, name) && JSON.stringify(first[name]) === JSON.stringify(second[name])
    )
  );
}

/**
 * Build the contract to write. A field that did not change keeps its SKILL.md
 * text values, with the keys PromptScript does not read.
 */
function mergeContract(
  prsContract: Record<string, Record<string, unknown>>,
  nativeContracts: readonly Record<string, unknown>[],
  written: Record<string, unknown>
): Record<string, unknown> {
  const contract = createSafeRecord<unknown>();
  for (const [name, field] of Object.entries(prsContract)) {
    const original = Object.hasOwn(written, name) ? written[name] : undefined;
    if (
      !isRecord(original) ||
      !nativeContracts.some((native) => isSameField(field, native[name]))
    ) {
      contract[name] = field;
      continue;
    }
    const otherKeys = Object.entries(field).filter(([key]) => !CONTRACT_FIELD_KEYS.has(key));
    contract[name] = { ...original, ...Object.fromEntries(otherKeys) };
  }
  return contract;
}

/**
 * Set top-level keys of raw YAML frontmatter, keeping the rest of the text as
 * it is. When the text has a form where that is not possible, for example a
 * flow mapping, the whole frontmatter is printed again.
 */
function setFrontmatterValues(
  filled: TextPart,
  values: Record<string, unknown>
): Omit<FrontmatterUpdate, 'files'> {
  const keys = Object.keys(values);
  const original = filled.text;
  // The raw text was already parsed as a valid SKILL.md frontmatter mapping.
  const document = parseDocument(original);
  const items = isMap(document.contents) ? document.contents.items : [];
  const edits: FrontmatterEdit[] = [];
  for (const [key, value] of Object.entries(values)) {
    const pair = items.find((item) => isScalar(item.key) && item.key.value === key);
    const isFirstAddition = edits.every((edit) => edit.start < original.length);
    edits.push(frontmatterEdit(original, key, value, pair, isFirstAddition));
  }
  edits.sort((first, second) => first.start - second.start);

  let text = '';
  let position = 0;
  for (const edit of edits) {
    text += original.slice(position, edit.start) + edit.text;
    position = edit.end;
  }
  text += original.slice(position);

  const result = parseDocument(text);
  if (result.errors.length === 0) {
    const written: unknown = result.toJS();
    const expected = { ...frontmatterValues(original), ...values };
    if (isRecord(written) && hasSameEntries(expected, written))
      return { original: filled, text, edits, keys };
  }

  for (const [key, value] of Object.entries(values)) {
    document.set(key, document.createNode(value, { aliasDuplicateObjects: false }));
  }
  return { original: filled, text: document.toString({ lineWidth: 0 }).trimEnd(), keys };
}

function frontmatterEdit(
  original: string,
  key: string,
  value: unknown,
  pair: { key: unknown; value: unknown } | undefined,
  isFirstAddition: boolean
): FrontmatterEdit {
  const valueRange = isNode(pair?.value) ? pair.value.range : undefined;
  if (typeof value === 'string' && valueRange) {
    const [start, end] = valueRange;
    const trailing = original.slice(start, end).endsWith('\n') ? '\n' : '';
    return { key, start, end, text: JSON.stringify(value) + trailing };
  }

  const block = stringify(
    { [key]: value },
    {
      aliasDuplicateObjects: false,
      defaultKeyType: 'PLAIN',
      defaultStringType: 'QUOTE_DOUBLE',
      doubleQuotedAsJSON: true,
      lineWidth: 0,
    }
  ).trimEnd();
  const keyRange = isNode(pair?.key) ? pair.key.range : undefined;
  if (!keyRange) {
    const isOnNewLine = isFirstAddition && (original === '' || original.endsWith('\n'));
    const start = original.length;
    return { key, start, end: start, text: isOnNewLine ? block : `\n${block}` };
  }

  const start = keyRange[0];
  const end = valueRange?.[1] ?? keyRange[1];
  let trailing = '';
  if (original.slice(start, end).endsWith('\n')) trailing = '\n';
  // An empty value ends right before its comment.
  else if (original.startsWith('#', end)) trailing = ' ';
  return { key, start, end, text: block + trailing };
}

/** The SKILL.md a skill's content was already read from, if any. */
function nativeSkillFile(skill: Record<string, Value>): string | null {
  const content = skill['content'];
  if (typeof content !== 'object' || content === null || Array.isArray(content)) return null;
  const loc = (content as { loc?: { file?: unknown } }).loc;
  return typeof loc?.file === 'string' && basename(loc.file) === 'SKILL.md' ? loc.file : null;
}

/** The place of a value in its skill file. */
interface ValuePlace extends SourceLocation {
  /** Set when only a part of the value is from the file, or the file is another one. */
  part?: FilePart;
  /** Set when the value belongs to its file, and not to the statement which declares the skill. */
  isHeld?: boolean;
}

/** A skill filled from its file. */
interface LoadedSkill {
  skill: Record<string, Value>;
  /** Positions in the file of the values which the skill took from its frontmatter. */
  locations: Map<string, ValuePlace>;
  /** The filled raw frontmatter with the .prs values in it. */
  rawFrontmatter: FrontmatterUpdate | undefined;
  /** The strings of the frontmatter as the parameters fill them. */
  strings: SkillFrontmatterLocations['strings'];
}

/** What is known when the skill file of one skill is read. */
interface SkillFillOptions {
  skillName: string;
  /** Where to write an `@extend` for the skill of a composed file. */
  extendIn: string | undefined;
  /** A file which uses this one can still give a missing argument. */
  deferParams: boolean;
  /** A file which uses this one can still fill a `{{template}}`. */
  deferTemplates: boolean;
  /** The .prs value of a key. */
  prsValue: SkillValueSource['prsValue'];
  logger: Logger;
}

/** The text of a SKILL.md, or undefined when it cannot be read or is generated. */
async function readNativeSkill(
  path: string | null,
  skillName: string,
  options: NativeSkillOptions | undefined,
  logger: Logger
): Promise<string | undefined> {
  if (path === null || !(await fileExists(path))) return undefined;
  const raw = await readSkillFile(path, logger);
  if (raw !== undefined && isGeneratedSkill(path, raw, options?.isGeneratedCopy)) {
    logger.verbose(`Ignoring generated SKILL.md for skill '${skillName}': ${path}`);
    return undefined;
  }
  return raw;
}

/**
 * Fill the parameters of an imported skill whose file is no SKILL.md, or whose
 * body a .prs file replaced. The file is read again, because an argument can
 * come after its names were filled with the defaults.
 */
async function refillImportedSkill(
  skill: Record<string, Value>,
  options: SkillFillOptions
): Promise<LoadedSkill | undefined> {
  const file = recordedFile(skill);
  if (!file || !(await fileExists(file.path))) return undefined;
  const raw = await readFile(file.path, 'utf-8');
  const source = { path: file.path, raw, parsed: parseSkillMd(raw, file.path) };
  return fillFromFile(skill, source, options, { takesBody: file.hasBody });
}

/** The value of a field of an object. */
function fieldValue(node: ValueNode | undefined, name: string): ValueNode | undefined {
  if (node?.type !== 'ObjectValueNode') return undefined;
  return [...node.fields].reverse().find((field) => field.name === name)?.value;
}

/** The canonical values of the skills of a block. */
function valueNodes(block: Block | undefined): ReadonlyMap<string, ValueNode> {
  if (!block) return new Map();
  const { entries } = reconcileBlockBody(
    block.canonicalBody ?? blockContentToBody(block.content),
    block.content
  );
  return new Map(
    entries.flatMap((entry) =>
      entry.type === 'FieldEntry' ? [[entry.name, entry.value] as const] : []
    )
  );
}

/** A value of a skill file to which a .prs file added or changed something. */
interface MixedValue {
  /** The value of the file as the arguments of before filled it. */
  known: Value;
  /** The same value, filled with the arguments of now. */
  filled: Value;
}

/** A value or a part of one which a skill file gave, and where it is written there. */
interface FilePart extends MixedValue {
  loc: SourceLocation;
  strings: readonly FrontmatterString[];
}

/** The keys of the texts which a skill file can give. */
const TEXT_KEYS = ['description', 'license', ...FILLED_KEYS] as const;

/**
 * The skill with a record of only those file values which are still written in
 * their file. A .prs file can write a text which is equal to the one of the file.
 */
function withoutPrsTexts(
  skill: Record<string, Value>,
  node: ValueNode | undefined
): Record<string, Value> {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  if (!known) return skill;
  const checked = { ...known };
  for (const key of TEXT_KEYS) {
    const file = fileOfValue(skill, key);
    const value = fieldValue(node, key);
    if (file === undefined || !value) continue;
    const own = writtenIn(file, known[key]!, value);
    if (own === undefined) delete checked[key];
    else checked[key] = own;
  }
  return { ...skill, [FILE_VALUES_KEY]: checked };
}

/** The part of a known value whose texts are written in `file`. */
function writtenIn(file: string, known: Value, node: ValueNode): Value | undefined {
  let own: Value | undefined;
  if (node.type === 'ObjectValueNode' && isRecord(known)) {
    const fields = new Map(node.fields.map((field) => [field.name, field.value]));
    const entries = Object.entries(known as Record<string, Value>).flatMap(([key, item]) => {
      const field = fields.get(key);
      const value = field ? writtenIn(file, item, field) : item;
      return value === undefined ? [] : [[key, value] as const];
    });
    own = Object.fromEntries(entries);
  } else if (node.type === 'ArrayValueNode' && Array.isArray(known)) {
    const written = node.elements.filter(({ value }) => isWrittenOutside(value, file));
    const texts = new Set(written.map(({ value }) => JSON.stringify(valueNodeToValue(value))));
    own = known.filter((item) => !texts.has(JSON.stringify(item)));
  } else if (!isWrittenOutside(node, file)) {
    own = known;
  }
  return own;
}

/** Whether a text of the value is written in another file than the given one. */
function isWrittenOutside(node: ValueNode, file: string): boolean {
  if (node.type === 'ObjectValueNode') {
    return node.fields.some((field) => isWrittenOutside(field.value, file));
  }
  if (node.type === 'ArrayValueNode') {
    return node.elements.some((element) => isWrittenOutside(element.value, file));
  }
  const written = writtenLoc(node);
  // Only the texts of a skill file have a place in it
  const isText = node.type !== 'ScalarValueNode' || typeof node.value === 'string';
  return isText && written.file !== file;
}

/** Where the text of a value is written, which can differ from the place of the value. */
function writtenLoc(node: ValueNode): SourceLocation {
  return node.loc[TEXT_PARTS]?.[0]?.loc ?? node.loc;
}

/** The fields of a filled value which the known one has too. */
function commonPart(filled: Value, known: Value): Value {
  let common = filled;
  if (isRecord(filled) && isRecord(known)) {
    const entries = Object.entries(filled as Record<string, Value>)
      .filter(([key]) => Object.hasOwn(known, key))
      .map(([key, item]) => [key, commonPart(item, known[key] as Value)] as const);
    common = Object.fromEntries(entries);
  }
  return common;
}

/** The parts which the file at `path` gave to the values of a skill in `keys`. */
function fileParts(
  skill: Record<string, Value>,
  keys: readonly FilledKey[],
  { path, parsed }: { path: string; parsed: ParsedSkillMd },
  fillPart: PartFill
): Map<string, FilePart> {
  const result = new Map<string, FilePart>();
  const values = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  const written = getSkillFrontmatterLocations(parsed);
  const strings = filledStrings(written?.strings ?? new Map(), fillPart);
  for (const key of keys) {
    const yamlKey = FRONTMATTER_KEYS.find(([skillKey]) => skillKey === key)![1];
    const loc = written?.blocks.get(yamlKey) ?? written?.fields.get(yamlKey);
    if (parsed[key] === undefined || !loc || fileOfValue(skill, key) !== path) continue;
    const known = values![key]!;
    const texts = fillTexts(parsed[key], (text) => fillPart({ text, loc }).text);
    const filled = commonPart(texts, known);
    result.set(key, { known, filled, loc, strings: strings.get(yamlKey) ?? [] });
  }
  return result;
}

/** Whether a .prs file added or changed a part of a value which a file gave. */
function isMixed(skill: Record<string, Value>, key: string): boolean {
  const known = (skill[FILE_VALUES_KEY] as Record<string, Value> | undefined)?.[key];
  return isRecord(known) && isRecord(skill[key]) && !isFileValue(skill, key);
}

/**
 * The parts which the skill has from another file than the SKILL.md at `path`,
 * for example from an import of the same name. They have the parameters of
 * their own file.
 */
async function otherFileParts(
  skill: Record<string, Value>,
  path: string,
  native: ParsedSkillMd,
  { skillName, extendIn, deferParams, deferTemplates, prsValue }: SkillFillOptions
): Promise<Map<string, FilePart>> {
  const keysByFile = new Map<string, FilledKey[]>();
  for (const key of TEXT_KEYS) {
    const file = fileOfValue(skill, key);
    if (file === undefined || file === path) continue;
    // A whole value stays only when this SKILL.md has none
    if (!isMixed(skill, key) && !(isFileValue(skill, key) && !native[key])) continue;
    keysByFile.set(file, [...(keysByFile.get(file) ?? []), key]);
  }
  const result = new Map<string, FilePart>();
  const args = extractSkillArgs(skill);
  const how = { skill: skillName, deferred: deferTemplates, composedIn: extendIn };
  for (const [file, keys] of keysByFile) {
    if (!(await fileExists(file))) continue;
    const parsed = parseSkillMd(await readFile(file, 'utf-8'), file);
    // A missing argument matters only when a value needs one
    const hasName = keys.some((key) => JSON.stringify(parsed[key] ?? '').includes('{{'));
    const waits = !hasName || (deferParams && lacksArgument(parsed.params, args));
    const fillPart: PartFill = waits
      ? (part) => part
      : skillPartFill(skill, parsed.params, args, how, argumentPlace(prsValue));
    for (const [key, part] of fileParts(skill, keys, { path: file, parsed }, fillPart)) {
      result.set(key, part);
    }
  }
  return result;
}

/** Fill the parts of a value which are still the ones of the file. */
function refillParts(value: Value, mixed: MixedValue): Value {
  let result = value;
  if (JSON.stringify(value) === JSON.stringify(mixed.known)) {
    result = mixed.filled;
  } else if (isRecord(value)) {
    const entries = Object.entries(value as Record<string, Value>).map(([key, item]) => {
      const part = mixedPart(mixed, key);
      return [key, part ? refillParts(item, part) : item] as const;
    });
    result = Object.fromEntries(entries);
  }
  return result;
}

function mixedPart({ known, filled }: MixedValue, key: string): MixedValue | undefined {
  if (!isRecord(known) || !isRecord(filled)) return undefined;
  if (!Object.hasOwn(known, key) || !Object.hasOwn(filled, key)) return undefined;
  return { known: known[key] as Value, filled: filled[key] as Value };
}

/** Fill the parsed frontmatter values which the .prs files leave to the skill file. */
function fillFrontmatterValues(
  filled: Record<string, Value>,
  skill: Record<string, Value>,
  parsed: ParsedSkillMd,
  fill: (text: string) => string,
  waits: boolean
): void {
  const isOpen = (key: string): boolean => !Object.hasOwn(skill, key) || isFileValue(skill, key);
  const description = textField(skill['description']) ?? skill['description'];
  if (parsed.description && !waits && (!description || isOpen('description'))) {
    filled['description'] = fill(parsed.description);
  }
  if (parsed.params !== undefined && isOpen('params')) {
    filled['params'] = parsed.params as unknown as Value;
  }
  for (const key of ['references', 'scripts'] as const) {
    if (parsed[key] !== undefined && isOpen(key)) filled[key] = parsed[key];
  }
  for (const key of FILLED_KEYS) {
    if (parsed[key] !== undefined && isOpen(key)) filled[key] = fillTexts(parsed[key], fill);
  }
  if (parsed.license !== undefined && (!skill['license'] || isOpen('license'))) {
    filled['license'] = fill(parsed.license);
  }
}

interface SkillFileUse {
  /** False when a .prs file replaced the body. */
  takesBody?: boolean;
  /** The parts which the skill has from other files. */
  others?: ReadonlyMap<string, FilePart>;
  /** The file with the body, when it is not the one with the frontmatter. */
  bodyFile?: SkillFile;
}

interface SkillFile {
  path: string;
  raw: string;
  parsed: ParsedSkillMd;
}

/** The body of a skill file, or only its place while an argument can still come. */
function filledBody(
  text: string,
  loc: SourceLocation,
  fillPart: PartFill,
  waits: boolean
): TextContent {
  const part = fillPart({ text, loc });
  return {
    type: 'TextContent',
    value: waits ? '' : part.text,
    loc: part.from ? { ...loc, [TEXT_PARTS]: [part] } : loc,
  };
}

/** A skill with the body and the frontmatter of its file, filled with its arguments. */
function fillFromFile(
  skill: Record<string, Value>,
  { path, raw, parsed }: SkillFile,
  { skillName, extendIn, deferParams, deferTemplates, prsValue, logger }: SkillFillOptions,
  { takesBody = true, others = new Map(), bodyFile = { path, raw, parsed } }: SkillFileUse = {}
): LoadedSkill {
  const filled: Record<string, Value> = { ...skill };
  const args = extractSkillArgs(skill);
  const how = { skill: skillName, deferred: deferTemplates, composedIn: extendIn };
  // A file which uses this one can still give a missing value, so keep only the
  // place of the body. The final file reads the skill file again.
  const waits = deferParams && lacksArgument(parsed.params, args);
  const fillPart: PartFill = waits
    ? (part) => part
    : skillPartFill(skill, parsed.params, args, how, argumentPlace(prsValue));
  const written = getSkillFrontmatterLocations(parsed);
  const place = written?.frontmatter ?? { file: path, line: 1, column: 1 };
  const fill = (text: string): string => fillPart({ text, loc: place }).text;
  const body = takesBody ? bodyFile.parsed.content : '';

  // The composition checks these after it binds the arguments of its `@use`.
  delete filled['__templateArgs'];
  if (extendIn !== undefined) filled['__templateArgs'] = templateParams(parsed, body, args);

  if (body)
    filled['content'] = filledBody(
      body,
      bodyLoc(bodyFile.raw, body, bodyFile.path),
      fillPart,
      waits
    );
  fillFrontmatterValues(filled, skill, parsed, fill, waits);
  const own = fileParts(
    skill,
    FILLED_KEYS.filter((key) => isMixed(skill, key)),
    { path, parsed },
    fillPart
  );
  const parts = new Map([...others, ...own]);
  // The .prs contract with the parts of other files as their parameters fill them
  const shown = { ...skill };
  for (const [key, part] of parts) {
    filled[key] = refillParts(skill[key]!, part);
    if (others.has(key) && isMixed(skill, key)) shown[key] = filled[key];
  }
  // The raw frontmatter starts on the line after the opening delimiter
  let rawFrontmatter: FrontmatterUpdate | undefined;
  if (parsed.rawFrontmatter !== undefined) {
    const start = { file: path, line: place.line + 1, column: 1 };
    const original = fillFrontmatter({ text: parsed.rawFrontmatter, loc: start }, fillPart);
    rawFrontmatter = rawFrontmatterWithPrsValues(
      parsed,
      original,
      shown,
      { skillName, skillMdPath: path, prsValue },
      logger
    );
    filled['__rawFrontmatter'] = rawFrontmatter.text;
  }
  recordFileValues(filled, path, skill, parts);
  // What an @extend appended goes after the body
  if (body) filled['content'] = withAppendedContent(filled['content'] as TextContent, skill);
  const locations = frontmatterValueLocations(skill, filled, written, path);
  for (const [key, part] of parts) locations.set(key, { ...part.loc, part });
  const strings = filledStrings(written?.strings ?? new Map(), fillPart);
  return { skill: filled, locations, rawFrontmatter, strings };
}

/** A value of the frontmatter which another skill file gave, and which this one does not take. */
interface DroppedValue {
  readonly key: string;
  readonly file: string;
  readonly value: Value;
}

/**
 * The skill without the frontmatter which another skill file gave, for example an import. This file
 * replaces all of it. A field which the project wrote stays next to the ones of this file, and a file
 * without frontmatter gives only its body.
 */
function withoutOtherFile(
  skill: Record<string, Value>,
  path: string,
  parsed: ParsedSkillMd
): { declared: Record<string, Value>; dropped: DroppedValue[] } {
  const declared = { ...skill };
  const dropped: DroppedValue[] = [];
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  if (!known || parsed.rawFrontmatter === undefined) return { declared, dropped };

  const values = { ...known };
  const files = { ...(known[OTHER_FILES_KEY] as Record<string, Value> | undefined) };
  for (const key of ['params', ...TEXT_KEYS] as const) {
    const file = fileOfValue(skill, key);
    if (file === undefined || file === path || !Object.hasOwn(skill, key)) continue;
    const value = isFileValue(skill, key) ? undefined : withoutKnown(skill[key]!, known[key]!);
    const own = parsed[key] as Value | undefined;
    delete declared[key];
    delete values[key];
    if (value !== undefined) declared[key] = value;
    if (isRecord(value) && isRecord(own)) {
      declared[key] = { ...own, ...value };
      values[key] = own;
      files[key] = path;
    }
    dropped.push({ key, file, value: known[key]! });
  }
  declared[FILE_VALUES_KEY] = { ...values, [OTHER_FILES_KEY]: files };
  return { declared, dropped };
}

/** The fields or items of a value which are not the known ones of a file. */
function withoutKnown(value: Value, known: Value): Value | undefined {
  if (Array.isArray(value) && Array.isArray(known)) {
    const texts = new Set(known.map((item) => JSON.stringify(item)));
    const own = value.filter((item) => !texts.has(JSON.stringify(item)));
    return own.length > 0 ? own : undefined;
  }
  if (!isRecord(value) || !isRecord(known) || isValueNode(value)) return value;
  const own = Object.entries(value as Record<string, Value>).filter(
    ([name, item]) =>
      !Object.hasOwn(known, name) || JSON.stringify(known[name]) !== JSON.stringify(item)
  );
  return own.length > 0 ? Object.fromEntries(own) : undefined;
}

/** What an agent loses without a message when the local file does not repeat it. */
const WARNED_KEYS: ReadonlySet<string> = new Set(['inputs', 'outputs', 'allowedTools']);

/**
 * The entry of the other files with the names which an imported file lost. A file which uses it can
 * still write one of them, so the entry file warns.
 */
const LOST_NAMES_KEY = '__lostNames';

/** The names under a key of the frontmatter of `file` which the local file `by` does not have. */
interface LostNames {
  readonly file: string;
  readonly by: string;
  readonly key: string;
  readonly names: readonly string[];
}

function recordedLostNames(skill: Record<string, Value>): readonly LostNames[] {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  const others = known?.[OTHER_FILES_KEY] as Record<string, unknown> | undefined;
  return (others?.[LOST_NAMES_KEY] ?? []) as readonly LostNames[];
}

function recordLostNames(skill: Record<string, Value>, lost: readonly LostNames[]): void {
  if (lost.length === 0) return;
  const known = skill[FILE_VALUES_KEY] as Record<string, Value>;
  const others = known[OTHER_FILES_KEY] as Record<string, Value> | undefined;
  const entry = { ...others, [LOST_NAMES_KEY]: lost as unknown as Value };
  skill[FILE_VALUES_KEY] = { ...known, [OTHER_FILES_KEY]: entry };
}

function lostNames(dropped: readonly DroppedValue[], by: string): LostNames[] {
  return dropped
    .filter(({ key }) => WARNED_KEYS.has(key))
    .map(({ key, file, value }) => ({ file, by, key, names: [...valueNames(value)] }));
}

/** Warn about each contract field and tool of an import which the result does not have. */
function warnLostNames(
  lost: readonly LostNames[],
  skill: Record<string, Value>,
  { skillName, logger }: SkillFillOptions
): void {
  const messages = new Map<string, { by: string; file: string; values: string[] }>();
  for (const { file, by, key, names } of lost) {
    const present = valueNames(skill[key]);
    const missing = names.filter((name) => !present.has(name));
    if (missing.length === 0) continue;
    const yamlKey = FRONTMATTER_KEYS.find(([skillKey]) => skillKey === key)![1];
    const id = JSON.stringify([by, file]);
    const message = messages.get(id) ?? { by, file, values: [] };
    message.values.push(`${yamlKey} (${missing.join(', ')})`);
    messages.set(id, message);
  }
  for (const { by, file, values } of messages.values()) {
    logger.warn(
      `Skill '${skillName}': ${by} replaces ${file} and does not have its ` +
        `${values.join(', ')}. Add them to ${by} to keep them.`
    );
  }
}

/** The field names of a contract, or the items of a list. */
function valueNames(value: Value | undefined): ReadonlySet<string> {
  if (Array.isArray(value)) return new Set(value.map((item) => String(item)));
  return new Set(isRecord(value) ? Object.keys(value) : []);
}

/** The file which an imported skill has its frontmatter from, when the local file has none. */
async function frontmatterSource(
  skill: Record<string, Value>,
  { path, parsed }: SkillFile
): Promise<SkillFile | undefined> {
  const file = parsed.rawFrontmatter === undefined ? recordedFile(skill)?.path : undefined;
  if (file === undefined || file === path || !(await fileExists(file))) return undefined;
  const raw = await readFile(file, 'utf-8');
  return { path: file, raw, parsed: parseSkillMd(raw, file) };
}

/**
 * The skill filled from its SKILL.md at `skillMdPath`, else from the file which
 * it was imported from. Undefined when there is no such file.
 */
async function loadSkill(
  skill: Record<string, Value>,
  skillMdPath: string | null,
  sharedResources: readonly SkillResource[],
  options: NativeSkillOptions | undefined,
  fillOptions: SkillFillOptions
): Promise<LoadedSkill | undefined> {
  const { skillName, logger } = fillOptions;
  const earlier = recordedLostNames(skill);
  const handleLost = (lost: readonly LostNames[], result: Record<string, Value>): void =>
    options?.discoverUndeclared === false
      ? recordLostNames(result, lost)
      : warnLostNames(lost, result, fillOptions);
  try {
    const raw = await readNativeSkill(skillMdPath, skillName, options, logger);
    if (skillMdPath === null || raw === undefined) {
      if (isWrittenInPrs(skill)) options?.onInlineSkill?.(skillName);
      const refilled = await refillImportedSkill(skill, fillOptions);
      handleLost(earlier, refilled?.skill ?? skill);
      return refilled;
    }
    options?.onSkillSource?.(skillMdPath, skillName, appendedContent(skill) !== undefined);
    const parsed = parseSkillMd(raw, skillMdPath);
    const { declared, dropped } = withoutOtherFile(skill, skillMdPath, parsed);
    // A SKILL.md always gives its own files
    if (parsed.references !== undefined) delete declared['references'];
    if (parsed.scripts !== undefined) delete declared['scripts'];
    const bodyFile = { path: skillMdPath, raw, parsed };
    const source = (await frontmatterSource(skill, bodyFile)) ?? bodyFile;
    const others = await otherFileParts(declared, source.path, source.parsed, fillOptions);
    // The content of an @extend is an overlay on the body, so it stays
    const takesBody = !hasReplacedContent(skill);
    const loaded = fillFromFile(declared, source, fillOptions, { takesBody, others, bodyFile });
    handleLost([...earlier, ...lostNames(dropped, skillMdPath)], loaded.skill);
    await addSkillResources(loaded.skill, parsed, skillMdPath, sharedResources, logger);
    return loaded;
  } catch (error: unknown) {
    throw skillLoadError(error, skillName, skillMdPath ?? recordedFile(skill)?.path ?? '');
  }
}

function readResourceValues(values: Value | undefined): SkillResource[] {
  const resources: SkillResource[] = [];
  if (!Array.isArray(values)) return resources;
  for (const value of values) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    const { relativePath, content, origin, executable } = value as Record<string, Value>;
    if (typeof relativePath !== 'string' || typeof content !== 'string') continue;
    resources.push({
      relativePath,
      content,
      ...(typeof origin === 'string' ? { origin } : {}),
      ...(typeof executable === 'boolean' ? { executable } : {}),
    });
  }
  return resources;
}

/** Add the files next to a SKILL.md, the files which it lists and the shared ones. */
async function addSkillResources(
  updatedSkill: Record<string, Value>,
  parsed: ParsedSkillMd,
  skillMdPath: string,
  sharedResources: readonly SkillResource[],
  logger: Logger
): Promise<void> {
  const frontmatterLocations = getSkillFrontmatterLocations(parsed);

  // Discover resource files alongside SKILL.md
  const skillDir = dirname(skillMdPath);
  const resources = await discoverSkillResources(skillDir, logger, [skillMdPath]);

  // Merge existing, skill-specific, and shared resources.
  const allResources = readResourceValues(updatedSkill['resources']);
  allResources.push(...resources);
  for (const shared of sharedResources) {
    allResources.push({
      relativePath: `@shared/${shared.relativePath}`,
      content: shared.content,
      ...(shared.origin ? { origin: shared.origin } : {}),
    });
  }

  // Load reference files listed in the SKILL.md frontmatter
  const skillRefs = parsed.references;
  if (skillRefs && skillRefs.length > 0) {
    const refResources = await resolveSkillReferences(
      skillRefs,
      skillDir,
      logger,
      frontmatterLocations?.frontmatter,
      frontmatterLocations?.items.get('references')
    );
    allResources.push(...refResources);
  }

  // Load script files listed in the SKILL.md frontmatter
  const skillScripts = parsed.scripts;
  if (skillScripts && skillScripts.length > 0) {
    const scriptResources = await resolveSkillScripts(
      skillScripts,
      skillDir,
      logger,
      frontmatterLocations?.frontmatter,
      frontmatterLocations?.items.get('scripts')
    );
    allResources.push(...scriptResources);
  }

  if (allResources.length > 0) {
    const resourcesByPath = new Map<string, SkillResource>();
    for (const resource of allResources) {
      resourcesByPath.set(resource.relativePath, resource);
    }
    const limited = limitSkillResources([...resourcesByPath.values()], {
      ...(frontmatterLocations?.frontmatter ?? {
        file: skillMdPath,
        line: 1,
        column: 1,
      }),
    });
    if (limited.errors[0]) throw limited.errors[0];
    updatedSkill['resources'] = limited.resources.map((resource) => ({
      relativePath: resource.relativePath,
      content: resource.content,
      ...(resource.origin ? { origin: resource.origin } : {}),
      ...(resource.executable !== undefined ? { executable: resource.executable } : {}),
    }));
  }
}

/** A file in a skills directory reads its skills from beside it, and discovers none. */
function isInSkillsDirectory(sourceFile: string): boolean {
  const sourceDir = dirname(sourceFile);
  return sourceDir.includes('@skills') || sourceDir.endsWith('/skills');
}

/**
 * The names of the skills {@link resolveNativeSkills} adds to a file which does not
 * declare them.
 */
export async function findUndeclaredSkillNames(
  sourceFile: string,
  localPath: string,
  options: NativeSkillOptions
): Promise<Set<string>> {
  if (options.discoverUndeclared === false || isInSkillsDirectory(sourceFile)) return new Set();

  const universal = options.universalDir
    ? await resolveUniversalDiscoveryDir(localPath, options, 'skills')
    : null;
  const directories = [resolve(localPath, 'skills'), ...(universal ? [universal] : [])];
  const names: string[] = [];
  for (const directory of directories) {
    const found = await discoverSkillDirs(directory, options.isGeneratedCopy);
    names.push(...found.keys());
  }
  return new Set(names);
}

/** The content of a `@skills` block as one which holds skills, with all that it has. */
export function skillEntriesContent(content: BlockContent): ObjectContent | MixedContent {
  if (content.type === 'TextContent') {
    return { type: 'MixedContent', text: content, properties: {}, loc: content.loc };
  }
  // A block which is written in braces is never an array
  return content as ObjectContent | MixedContent;
}

/** Where to write an `@extend` for the skill which a composition takes from the block. */
function composedPlace(skillsBlock: Block | undefined): string {
  // Nothing can be written after the skill of a composed SKILL.md or directory.
  return skillsBlock?.loc.file.endsWith('.prs')
    ? 'the composed file'
    : 'a .prs file which you compose instead';
}

/** Undefined for a file which cannot be read, so the skill stays as it is. */
async function readSkillFile(skillMdPath: string, logger: Logger): Promise<string | undefined> {
  try {
    return await readFile(skillMdPath, 'utf-8');
  } catch {
    logger.verbose(`Failed to read skill file: ${skillMdPath}`);
    return undefined;
  }
}

function skillLoadError(error: unknown, skillName: string, skillMdPath: string): ResolveError {
  if (error instanceof ResolveError) return error;
  const reason = error instanceof Error ? error.message : String(error);
  return new ResolveError(`Failed to load skill '${skillName}': ${reason}`, {
    file: skillMdPath,
    line: 1,
    column: 1,
  });
}

/**
 * Resolve native SKILL.md files for skills defined in the AST.
 *
 * For each skill in the @skills block, checks if a corresponding SKILL.md
 * file exists in the local skills directory, optionally in .agents/skills/,
 * or in the registry at @skills/<name>/SKILL.md. If found, the
 * skill's content is replaced with the native file content.
 *
 * @param ast - The resolved AST
 * @param registryPath - Path to the registry
 * @param sourceFile - The source file path (to determine relative skill location)
 * @param localPath - Optional path to local .promptscript directory
 * @param options - Optional skill resolution options
 * @returns Updated AST with native skill content
 *
 * @internal
 */
export async function resolveNativeSkills(
  ast: Program,
  registryPath: string,
  sourceFile: string,
  localPath?: string,
  options?: NativeSkillOptions
): Promise<Program> {
  const logger = options?.logger ?? noopLogger;

  // Find @skills block (may not exist yet if auto-discovery adds skills)
  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');

  const skillsContent = skillsBlock
    ? skillEntriesContent(skillsBlock.content)
    : makeObjectContent({}, sourceFile);

  const updatedProperties: Record<string, Value> = { ...skillsContent.properties };
  let hasUpdates = false;

  // Determine base path for skills
  // If source file is in a skills directory, use its parent as base
  const sourceDir = dirname(sourceFile);
  const isSkillsDir = isInSkillsDirectory(sourceFile);

  // Auto-discover skills from local and universal directories
  // Tracks discovered skill name → absolute directory path for later resolution
  const discoveredSkillPaths = new Map<string, string>();
  const copyPaths = new Map<string, string>();
  const universalSkillsDir =
    !isSkillsDir && localPath && options?.universalDir
      ? await resolveUniversalDiscoveryDir(localPath, options, 'skills')
      : null;

  if (!isSkillsDir && localPath) {
    const discoveryDirs: string[] = [resolve(localPath, 'skills')];
    if (universalSkillsDir) discoveryDirs.push(universalSkillsDir);

    for (const dir of discoveryDirs) {
      const discovered = await discoverSkillDirs(dir, options?.isGeneratedCopy);
      for (const [skillName, skillDir] of discovered) {
        // Only add if not already declared in @skills block
        if (options?.discoverUndeclared !== false && !Object.hasOwn(updatedProperties, skillName)) {
          logger.verbose(`Auto-discovered skill: ${skillName} (from ${skillDir})`);
          updatedProperties[skillName] = {};
          hasUpdates = true;
        }
        // Track the path even for explicitly declared skills so we can resolve SKILL.md
        if (discoveredSkillPaths.has(skillName)) continue;
        const skillMd = resolve(skillDir, 'SKILL.md');
        if (dir === universalSkillsDir && (await isCopy(skillMd, options?.isCopyOfSource))) {
          copyPaths.set(skillName, skillMd);
        } else {
          discoveredSkillPaths.set(skillName, skillDir);
        }
      }
    }
  }

  // If no skills block existed and no auto-discovered skills, nothing to do
  if (Object.keys(updatedProperties).length === 0) {
    return ast;
  }

  // Discover shared resources from .promptscript/shared/ directory
  let sharedResources: SkillResource[] = [];
  if (localPath) {
    const sharedDir = resolve(localPath, 'shared');
    if (await fileExists(sharedDir)) {
      try {
        sharedResources = await discoverSkillResources(sharedDir, logger);
        if (sharedResources.length > 0) {
          logger.verbose(`Discovered ${sharedResources.length} shared resources from ${sharedDir}`);
        }
      } catch {
        logger.verbose(`Failed to discover shared resources from ${sharedDir}`);
      }
    }
  }

  // A composed file gives away one skill, and nothing reads that file again.
  const picked = pickedSkill(options, updatedProperties, sourceFile);
  const extendIn = composedPlace(skillsBlock);

  /** Positions in SKILL.md of the values each skill took from its frontmatter. */
  const nativeLocations = new Map<string, Map<string, ValuePlace>>();
  const frontmatterUpdates = new Map<string, PlacedUpdate>();
  const nativeStrings = new Map<string, SkillFrontmatterLocations['strings']>();

  const skillNodes = valueNodes(skillsBlock);

  // Resolve each skill's SKILL.md content and resources
  for (const [skillName, skillValue] of Object.entries(updatedProperties)) {
    if (typeof skillValue !== 'object' || skillValue === null || Array.isArray(skillValue)) {
      continue;
    }

    // Validate skill name to prevent path traversal
    if (!isSafeSkillName(skillName)) {
      logger.verbose(`Skipping skill with unsafe name: ${skillName}`);
      continue;
    }

    const skillObj = skillValue as Record<string, Value>;
    const composed = skillName === picked;
    const fillOptions: SkillFillOptions = {
      skillName,
      extendIn: composed ? extendIn : undefined,
      deferParams: options?.deferParams === true && !composed,
      deferTemplates: options?.deferTemplates === true,
      prsValue: (key) => fieldValue(skillNodes.get(skillName), key),
      logger,
    };

    // Try to find native SKILL.md
    const skillMdPath: string | null = isSkillsDir
      ? resolve(sourceDir, skillName, 'SKILL.md')
      : await (async () => {
          const discoveredDir = discoveredSkillPaths.get(skillName);
          if (discoveredDir) return resolve(discoveredDir, 'SKILL.md');

          const localCandidate = localPath
            ? resolve(localPath, 'skills', skillName, 'SKILL.md')
            : null;
          const copy = copyPaths.get(skillName);
          const universalCandidate =
            universalSkillsDir && !copy ? resolve(universalSkillsDir, skillName, 'SKILL.md') : null;
          const registryCandidate = resolve(registryPath, '@skills', skillName, 'SKILL.md');

          if (localCandidate && (await fileExists(localCandidate))) return localCandidate;
          // A generated file is no source, so it must not hide the registry.
          if (
            universalCandidate &&
            (await fileExists(universalCandidate)) &&
            !(await isGeneratedOutput(universalCandidate, options?.isGeneratedCopy))
          )
            return universalCandidate;
          // A skill already read from a SKILL.md (for example by an inherited
          // project) is read again from that file, so this project's arguments
          // and shared files apply. The registry does not outrank it.
          const other = nativeSkillFile(skillObj) ?? registryCandidate;
          // The copy is the last source left, unless the file writes the skill itself.
          if (copy && isUnwritten(skillObj) && !(await fileExists(other))) return copy;
          return other;
        })();

    const known = withoutPrsTexts(skillObj, skillNodes.get(skillName));
    const loaded = await loadSkill(known, skillMdPath, sharedResources, options, fillOptions);
    if (loaded) {
      updatedProperties[skillName] = loaded.skill;
      const isLocal = isInLocalSkills(skillMdPath, localPath, universalSkillsDir);
      nativeLocations.set(skillName, heldPlaces(loaded.locations, skillMdPath, isLocal));
      if (loaded.rawFrontmatter) {
        const update = placedUpdate(loaded.rawFrontmatter, skillMdPath, isLocal);
        frontmatterUpdates.set(skillName, update);
      }
      nativeStrings.set(skillName, loaded.strings);
      hasUpdates = true;
    }
  }

  if (!hasUpdates) {
    return ast;
  }

  // Create updated skills block
  const updatedSkillsBlock: Block = {
    ...(skillsBlock ?? {
      type: 'Block' as const,
      name: 'skills',
      content: skillsContent,
      loc: { file: sourceFile, line: 1, column: 1, offset: 0 },
    }),
    content: {
      ...skillsContent,
      properties: updatedProperties,
    },
  };
  updatedSkillsBlock.canonicalBody = withNativeLocations(
    updatedSkillsBlock,
    nativeLocations,
    frontmatterUpdates,
    nativeStrings
  );

  // Replace or add skills block in AST
  const updatedBlocks = skillsBlock
    ? ast.blocks.map((b) => (b === skillsBlock ? updatedSkillsBlock : b))
    : [...ast.blocks, updatedSkillsBlock];

  return {
    ...ast,
    blocks: updatedBlocks,
  };
}

/** Keys of a skill that can come from SKILL.md frontmatter, with their YAML names. */
const FRONTMATTER_KEYS: ReadonlyArray<readonly [skillKey: string, yamlKey: string]> = [
  ['description', 'description'],
  ['params', 'params'],
  ['inputs', 'inputs'],
  ['outputs', 'outputs'],
  ['references', 'references'],
  ['scripts', 'scripts'],
  ['compatibility', 'compatibility'],
  ['metadata', 'metadata'],
  ['allowedTools', 'allowed-tools'],
  ['license', 'license'],
];

/**
 * Where the frontmatter values of a skill are written. `__rawFrontmatter` starts
 * on the line after the opening `---`.
 */
function frontmatterValueLocations(
  declared: Record<string, Value>,
  updated: Record<string, Value>,
  locations: SkillFrontmatterLocations | undefined,
  skillMdPath: string
): Map<string, ValuePlace> {
  const result = new Map<string, ValuePlace>([
    // The raw frontmatter starts on the line after the opening delimiter
    [
      '__rawFrontmatter',
      { file: skillMdPath, line: (locations?.frontmatter.line ?? 1) + 1, column: 1 },
    ],
  ]);
  for (const [skillKey, yamlKey] of FRONTMATTER_KEYS) {
    const location = locations?.blocks.get(yamlKey) ?? locations?.fields.get(yamlKey);
    // A value which stays the same keeps its place: an import already placed the
    // ones of its file, and a .prs file can write an equal one
    const isSame = JSON.stringify(updated[skillKey]) === JSON.stringify(declared[skillKey]);
    // An equal value of another skill file is now the one of this file
    const isMoved =
      isFileValue(declared, skillKey) && fileOfValue(declared, skillKey) !== skillMdPath;
    if (location && (!isSame || isMoved)) result.set(skillKey, location);
  }
  return result;
}

/**
 * A value read from SKILL.md. Its texts are reported in that file, while its
 * position stays in the project, which is what exclusions and the external
 * content skip look at.
 */
function placeInSkillFile(
  node: ValueNode,
  written: SourceLocation,
  strings: readonly FrontmatterString[] = [],
  path: FrontmatterString['path'] = [],
  used: Set<FrontmatterString> = new Set()
): ValueNode {
  const place = <T extends { value: ValueNode }>(item: T, step: string | number): T => ({
    ...item,
    value: placeInSkillFile(item.value, written, strings, [...path, step], used),
  });
  if (node.type === 'ObjectValueNode') {
    return { ...node, fields: node.fields.map((field) => place(field, field.name)) };
  }
  if (node.type === 'ArrayValueNode') return { ...node, elements: node.elements.map(place) };
  if (node.type !== 'ScalarValueNode' || typeof node.value !== 'string') return node;
  const value = node.value;
  const steps = JSON.stringify(path);
  // Equal strings of another path are matched in the order in which they are written
  const equal = strings.filter((string) => string.value.trim() === value.trim());
  // An item of a comma separated list is written inside the string of the list
  const found =
    equal.find((string) => JSON.stringify(string.path) === steps) ??
    equal.find((string) => !used.has(string)) ??
    equal[0] ??
    strings.find((string) => string.value.includes(value));
  if (found) used.add(found);
  const filled = found?.part?.text.trim() === value.trim() ? found.part : undefined;
  const part = filled ?? {
    text: value,
    loc: found?.loc ?? written,
    reshaped: found?.exact === false,
  };
  return { ...node, loc: { ...node.loc, [TEXT_PARTS]: [part] } };
}

function textOf(value: Value): string {
  return textField(value) ?? '';
}

/** The text of a description as the frontmatter gets it, with its place. */
function descriptionPart(node: ValueNode): TextPart {
  const text = textOf(valueNodeToValue(node));
  const part = node.loc[TEXT_PARTS]?.[0];
  if (!part) return { text, loc: node.loc };
  return node.type === 'TextValueNode' && part.text !== text
    ? { text, loc: part.loc, reshaped: true }
    : part;
}

/**
 * The same value, held by the file which its text was read from. A skill which
 * an import loaded has no statement, so its values are held by SKILL.md.
 */
function heldByOwnFile(node: ValueNode): ValueNode {
  const held = <T extends { value: ValueNode }>(item: T): T => ({
    ...item,
    value: heldByOwnFile(item.value),
  });
  if (node.type === 'ObjectValueNode') return { ...node, fields: node.fields.map(held) };
  if (node.type === 'ArrayValueNode') return { ...node, elements: node.elements.map(held) };
  const parts = node.loc[TEXT_PARTS];
  if (!parts?.[0]) return node;
  return { ...node, loc: { ...parts[0].loc, [TEXT_PARTS]: parts } };
}

/** Whether a SKILL.md is one of the project, and not of an import or the registry. */
function isInLocalSkills(
  skillMdPath: string | null,
  localPath: string | undefined,
  universalSkillsDir: string | null
): boolean {
  const roots = [localPath && resolve(localPath, 'skills'), universalSkillsDir];
  return roots.some((root) => skillMdPath && root && skillMdPath.startsWith(root + sep));
}

/**
 * The places of the values of a skill. A project file holds its values itself,
 * also when an import declares the skill, and so does each other file.
 */
function heldPlaces(
  places: ReadonlyMap<string, ValuePlace>,
  skillMdPath: string | null,
  isLocal: boolean
): Map<string, ValuePlace> {
  return new Map(
    [...places].map(([key, place]) => {
      const isOther = skillMdPath !== null && place.file !== skillMdPath;
      return [key, { ...place, isHeld: isLocal || isOther }];
    })
  );
}

/** Place only the parts of a value which the file gave and new arguments filled. */
function placeParts(
  node: ValueNode,
  mixed: MixedValue,
  { loc, strings }: Pick<FilePart, 'loc' | 'strings'>,
  path: FrontmatterString['path'] = []
): ValueNode {
  // A part which stays the same keeps its place
  if (JSON.stringify(mixed.known) === JSON.stringify(mixed.filled)) return node;
  const value = valueNodeToValue(node);
  if (JSON.stringify(value) === JSON.stringify(mixed.filled)) {
    return placeInSkillFile(createValueNode(value, node.loc), loc, strings, path);
  }
  if (node.type !== 'ObjectValueNode') return node;
  const fields = node.fields.map((field) => {
    const part = mixedPart(mixed, field.name);
    if (!part) return field;
    const value = placeParts(field.value, part, { loc, strings }, [...path, field.name]);
    return { ...field, value };
  });
  return { ...node, fields };
}

/**
 * The canonical body of the skills block, with the values read from SKILL.md
 * placed in that file, so that a finding in them names it.
 */
function withNativeLocations(
  block: Block,
  locations: ReadonlyMap<string, ReadonlyMap<string, ValuePlace>>,
  frontmatterUpdates: ReadonlyMap<string, PlacedUpdate>,
  frontmatterStrings: ReadonlyMap<string, SkillFrontmatterLocations['strings']>,
  finish: (skill: ValueNode) => ValueNode = (skill) => skill
): BlockBody {
  const body = reconcileBlockBody(
    block.canonicalBody ?? blockContentToBody(block.content),
    block.content
  );
  const place = (name: string, node: ValueNode): ValueNode => {
    const found = locations.get(name);
    if (!found || node.type !== 'ObjectValueNode') return node;
    const own = node.fields.find((field) => field.name === 'description')?.value;
    // A description which parameters filled is still the one of SKILL.md
    const description = own && descriptionPart(own);
    const strings = frontmatterStrings.get(name);
    const placedField = (field: ObjectFieldNode): ObjectFieldNode => {
      const written = found.get(field.name);
      if (!written) return field;
      const hold = written.isHeld ? heldByOwnFile : (value: ValueNode): ValueNode => value;
      const value = createValueNode(valueNodeToValue(field.value), field.value.loc);
      const yamlKey = FRONTMATTER_KEYS.find(([key]) => key === field.name)?.[1];
      const texts = yamlKey ? strings?.get(yamlKey) : [];
      if (written.part) {
        return { ...field, value: hold(placeParts(field.value, written.part, written.part)) };
      }
      const placed = placeInSkillFile(value, written, texts);
      if (field.name !== '__rawFrontmatter') return { ...field, value: hold(placed) };
      const update = frontmatterUpdates.get(name);
      if (update === undefined) return { ...field, value: hold(placed) };
      const parts = rawFrontmatterParts(update, (key) => {
        const value = node.fields.find((candidate) => candidate.name === key);
        if (!value) return undefined;
        const text = key === 'description' ? description : undefined;
        return {
          text: text ?? { text: '', loc: value.value.loc },
          value: placedField(value).value,
        };
      });
      if (!parts) return { ...field, value: hold(placed) };
      const loc = { ...placed.loc, [TEXT_PARTS]: parts };
      return { ...field, value: hold({ ...placed, loc }) };
    };
    return { ...node, fields: node.fields.map(placedField) };
  };
  return {
    ...body,
    entries: body.entries.map((entry) =>
      entry.type === 'FieldEntry'
        ? { ...entry, value: finish(place(entry.name, entry.value)) }
        : entry
    ),
  };
}

/** The SKILL.md an imported skill was built from, by its properties. */
const importedSkills = new WeakMap<object, { parsed: ParsedSkillMd; path: string }>();

/**
 * Note the file which the properties of an imported skill were read from.
 *
 * @internal Used by the resolver and auto-discovery.
 */
export function rememberSkillSource(props: object, parsed: ParsedSkillMd, path: string): void {
  importedSkills.set(props, { parsed, path });
}

/**
 * A skills block of imported skills, with their frontmatter values placed in
 * their SKILL.md, as for a skill of the project.
 *
 * @internal Used by the resolver and auto-discovery.
 */
export function placeImportedSkills(block: Block): Block {
  const locations = new Map<string, Map<string, SourceLocation>>();
  const strings = new Map<string, SkillFrontmatterLocations['strings']>();
  const properties = (block.content as ObjectContent).properties;
  for (const [name, props] of Object.entries(properties)) {
    const source = importedSkills.get(props as object);
    const found = source && getSkillFrontmatterLocations(source.parsed);
    if (!found) continue;
    const skill = props as Record<string, Value>;
    locations.set(name, frontmatterValueLocations({}, skill, found, source.path));
    strings.set(name, found.strings);
  }
  return {
    ...block,
    canonicalBody: withNativeLocations(block, locations, new Map(), strings, heldByOwnFile),
  };
}

/**
 * Build the shortcut value of a command file. A file with frontmatter becomes
 * an object, so its description, argument hint, allowed tools and model reach
 * the generated command and the frontmatter is not copied into the body. A
 * file without frontmatter stays plain text, as before.
 *
 * @internal
 */
export function commandValueFromFile(
  content: string,
  sourceFile: string,
  logger?: Logger,
  parsed: MarkdownFrontmatter | null = parseMarkdownFrontmatter(content, sourceFile, logger)
): Value {
  const body = parsed ? parsed.body : dedentText(content);
  const loc = bodyLoc(content, body, sourceFile);
  if (!parsed) {
    return { type: 'TextContent', value: body, loc };
  }
  const command: Record<string, Value> = {
    ...commandPropsFromFrontmatter(parsed.fields, sourceFile),
    prompt: true,
    content: { type: 'TextContent', value: parsed.body, loc },
  };
  rememberMarkdownSource(command, parsed, sourceFile);
  return command;
}

/** The YAML key of each property of an agent or command which is named differently. */
const MARKDOWN_YAML_KEYS: Readonly<Record<string, string>> = {
  argumentHint: 'argument-hint',
  allowedTools: 'allowed-tools',
};

/** The file an agent or command was read from, by its properties. */
const markdownSources = new WeakMap<object, { parsed: MarkdownFrontmatter; path: string }>();

/**
 * Note the file which the properties of an agent or command were read from.
 *
 * @internal Used by the resolver and auto-discovery.
 */
export function rememberMarkdownSource(
  props: object,
  parsed: MarkdownFrontmatter,
  path: string
): void {
  markdownSources.set(props, { parsed, path });
}

/**
 * A block of agents or commands, with their frontmatter values placed in the
 * markdown file they come from. A body already has its position.
 *
 * @internal Used by the resolver and auto-discovery.
 */
export function placeMarkdownValues(block: Block): Block {
  const properties = (block.content as ObjectContent).properties;
  const body = reconcileBlockBody(
    block.canonicalBody ?? blockContentToBody(block.content),
    block.content
  );
  const entries = body.entries.map((entry) => {
    if (entry.type !== 'FieldEntry' || entry.value.type !== 'ObjectValueNode') return entry;
    const source = markdownSources.get(properties[entry.name] as object);
    if (!source) return entry;
    const top = { file: source.path, line: 1, column: 1 };
    const fields = entry.value.fields.map((field) => {
      if (field.name === 'content') return field;
      const yamlKey = MARKDOWN_YAML_KEYS[field.name] ?? field.name;
      const value = createValueNode(valueNodeToValue(field.value), field.value.loc);
      const strings = source.parsed.strings?.get(yamlKey);
      return { ...field, value: heldByOwnFile(placeInSkillFile(value, top, strings)) };
    });
    return { ...entry, value: { ...entry.value, fields } };
  });
  return { ...block, canonicalBody: { ...body, entries } };
}

/**
 * Discover command .md files from a directory.
 * Each .md file becomes a shortcut: filename (without .md) → file content.
 *
 * @param dir - Absolute path to the commands directory
 * @param logger - Optional logger
 * @returns Record of command name → TextContent value
 */
async function discoverCommandFiles(
  dir: string,
  logger: Logger = noopLogger
): Promise<Record<string, Value>> {
  const commands: Record<string, Value> = {};
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      if (entry.isSymbolicLink()) continue;

      const cmdName = '/' + entry.name.replace(/\.md$/, '');
      const fullPath = resolve(dir, entry.name);

      try {
        const fileStat = await lstat(fullPath);
        if (fileStat.isSymbolicLink()) continue;
        if (fileStat.size > MAX_RESOURCE_SIZE) {
          logger.verbose(`Skipping oversized command file: ${entry.name}`);
          continue;
        }

        const content = await readFile(fullPath, 'utf-8');
        if (content.includes('\0')) {
          logger.verbose(`Skipping binary command file: ${entry.name}`);
          continue;
        }
        if (isGeneratedByPromptScript(content)) {
          logger.verbose(`Skipping generated command file: ${entry.name}`);
          continue;
        }

        commands[cmdName] = commandValueFromFile(content, fullPath, logger);

        logger.verbose(`Auto-discovered command: ${cmdName} (from ${dir})`);
      } catch (error: unknown) {
        if (error instanceof ResolveError) throw error;
        logger.verbose(`Skipping unreadable command file: ${entry.name}`);
      }
    }
  } catch (error: unknown) {
    if (error instanceof ResolveError) throw error;
    // Directory doesn't exist or can't be read
  }
  return commands;
}

/**
 * Auto-discover command .md files from local and universal directories
 * and inject them into the @shortcuts block.
 *
 * Scans .promptscript/commands/ and optionally .agents/commands/ for .md files.
 * Each file becomes a shortcut entry with the filename as command name.
 * Explicitly declared shortcuts in .prs files take precedence.
 *
 * @param ast - The resolved AST
 * @param sourceFile - The source file path
 * @param localPath - Path to local .promptscript directory
 * @param options - Skill resolution options (reuses universalDir and logger)
 * @returns Updated AST with discovered commands
 *
 * @internal
 */
export async function resolveNativeCommands(
  ast: Program,
  sourceFile: string,
  localPath?: string,
  options?: NativeSkillOptions
): Promise<Program> {
  if (!localPath) return ast;

  const logger = options?.logger ?? noopLogger;

  // Collect commands from discovery directories
  const allCommands: Record<string, Value> = {};

  // Local commands first
  const localCommands = await discoverCommandFiles(resolve(localPath, 'commands'), logger);
  Object.assign(allCommands, localCommands);

  // Universal commands (don't overwrite local)
  if (options?.universalDir) {
    const universalCommandsDir = await resolveUniversalDiscoveryDir(localPath, options, 'commands');
    if (universalCommandsDir) {
      const universalCommands = await discoverCommandFiles(universalCommandsDir, logger);
      for (const [name, value] of Object.entries(universalCommands)) {
        if (!(name in allCommands)) {
          allCommands[name] = value;
        }
      }
    }
  }

  if (Object.keys(allCommands).length === 0) return ast;

  // Find existing @shortcuts block
  const shortcutsBlock = ast.blocks.find((b) => b.name === 'shortcuts');
  const shortcutsContent: ObjectContent =
    shortcutsBlock && shortcutsBlock.content.type === 'ObjectContent'
      ? (shortcutsBlock.content as ObjectContent)
      : {
          type: 'ObjectContent',
          properties: {},
          loc: { file: sourceFile, line: 1, column: 1 },
        };

  // Merge: existing shortcuts take precedence over discovered ones
  const mergedProperties: Record<string, Value> = { ...allCommands };
  for (const [name, value] of Object.entries(shortcutsContent.properties)) {
    mergedProperties[name] = value; // Explicit declarations win
  }

  // Check if anything actually changed
  const existingKeys = new Set(Object.keys(shortcutsContent.properties));
  const hasNewCommands = Object.keys(allCommands).some((k) => !existingKeys.has(k));
  if (!hasNewCommands) return ast;

  const updatedBlock: Block = {
    ...(shortcutsBlock ?? {
      type: 'Block' as const,
      name: 'shortcuts',
      content: shortcutsContent,
      loc: { file: sourceFile, line: 1, column: 1, offset: 0 },
    }),
    content: {
      ...shortcutsContent,
      properties: mergedProperties,
    },
  };
  const placedBlock = placeMarkdownValues(updatedBlock);

  const updatedBlocks = shortcutsBlock
    ? ast.blocks.map((b) => (b === shortcutsBlock ? placedBlock : b))
    : [...ast.blocks, placedBlock];

  return {
    ...ast,
    blocks: updatedBlocks,
  };
}

// ============================================================
// Agent auto-discovery
// ============================================================

/**
 * Frontmatter and body of an agent or command markdown file.
 */
export interface MarkdownFrontmatter {
  /** Top-level frontmatter fields */
  fields: Record<string, unknown>;
  /** Markdown body after the closing delimiter, without a leading marker, trimmed */
  body: string;
  /** Where the strings of each key are written, unless the line parser read them */
  strings?: SkillFrontmatterLocations['strings'];
}

/**
 * Old line parser, kept as a fallback for files whose frontmatter is not
 * valid YAML (for example `description: Use when: x`). It reads one
 * `key: value` pair per line. It returns null when a line needs real YAML
 * (an indented line, a block list, a folded or literal scalar), so such a
 * value is never read wrong or dropped.
 */
function parseLegacyFrontmatter(content: string): MarkdownFrontmatter | null {
  const trimmed = content.trimStart();
  if (!trimmed.startsWith('---')) return null;
  const lines = trimmed.split('\n').map((line) => line.replace(/\r$/, ''));
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === '---');
  if (end < 0) return null;

  const fields: Record<string, unknown> = {};
  for (const line of lines.slice(1, end)) {
    const entry = parseLegacyLine(line);
    if (entry === null) return null;
    if (entry !== undefined) fields[entry.key] = entry.value;
  }
  return { fields, body: dedentText(stripLeadingHtmlMarker(lines.slice(end + 1).join('\n'))) };
}

/**
 * Read one `key: value` line. Returns undefined for a line to skip and null
 * for a line that needs real YAML.
 */
function parseLegacyLine(line: string): { key: string; value: unknown } | null | undefined {
  if (line.trim() === '' || line.startsWith('#')) return undefined;
  // An indented line or a list item belongs to the key above it.
  if (/^\s/.test(line) || line === '-' || line.startsWith('- ')) return null;
  const colon = line.indexOf(':');
  const key = colon > 0 ? line.slice(0, colon) : '';
  if (!/^[A-Za-z][\w-]*$/.test(key)) return undefined;

  const raw = line.slice(colon + 1).trim();
  if (/^[>|][-+0-9]*$/.test(raw)) return null;
  if (raw === '') return { key, value: null };
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const items = raw
      .slice(1, -1)
      .split(',')
      .map((item) => unquoteLegacy(item.trim()))
      .filter(Boolean);
    return { key, value: items };
  }
  return { key, value: unquoteLegacy(raw) };
}

function unquoteLegacy(value: string): string {
  const first = value.charAt(0);
  const start = first === '"' || first === "'" ? 1 : 0;
  const last = value.at(-1);
  const end =
    value.length > start && (last === '"' || last === "'") ? value.length - 1 : value.length;
  return value.slice(start, end);
}

/**
 * Parse the frontmatter of an agent or command file with the YAML parser used
 * for SKILL.md. Frontmatter that is not valid YAML falls back to the old line
 * parser, so files that loaded before still load, and a warning names the file.
 *
 * @returns Parsed frontmatter, or null when the file has no frontmatter
 * @internal
 */
export function parseMarkdownFrontmatter(
  content: string,
  sourceFile: string,
  logger?: Logger
): MarkdownFrontmatter | null {
  const frontmatter = extractSkillFrontmatter(content, sourceFile);
  if (frontmatter === null) return null;
  try {
    const parsed = parseYamlFrontmatter(frontmatter, sourceFile);
    return {
      fields: parsed.fields,
      body: dedentText(stripLeadingHtmlMarker(frontmatter.body)),
      strings: parsed.strings,
    };
  } catch (error: unknown) {
    if (!(error instanceof ResolveError)) throw error;
    const legacy = parseLegacyFrontmatter(content);
    // Frontmatter that is neither valid YAML nor simple lines can not be
    // read safely, so stop here instead of dropping fields.
    if (!legacy) throw error;
    logger?.warn(
      `${sourceFile}: frontmatter is not valid YAML (${error.message}). ` +
        'Read it one "key: value" per line instead. Quote values that contain ": ".'
    );
    return legacy;
  }
}

/**
 * Discover agent .md files from a directory.
 * Reads files with YAML frontmatter (name, description, tools, model)
 * and returns them as ObjectContent property entries for the @agents block.
 */
async function discoverAgentFiles(
  dir: string,
  logger: Logger = noopLogger
): Promise<Record<string, { value: Value; source: string }>> {
  const agents: Record<string, { value: Value; source: string }> = {};
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      if (entry.isSymbolicLink()) continue;

      const fullPath = resolve(dir, entry.name);

      try {
        const fileStat = await lstat(fullPath);
        if (fileStat.isSymbolicLink()) continue;
        if (fileStat.size > MAX_RESOURCE_SIZE) {
          logger.verbose(`Skipping oversized agent file: ${entry.name}`);
          continue;
        }

        const fileContent = await readFile(fullPath, 'utf-8');
        if (fileContent.includes('\0')) {
          logger.verbose(`Skipping binary agent file: ${entry.name}`);
          continue;
        }
        if (isGeneratedByPromptScript(fileContent)) {
          logger.verbose(`Skipping generated agent file: ${entry.name}`);
          continue;
        }

        const parsed = parseMarkdownFrontmatter(fileContent, fullPath, logger);
        if (!parsed) {
          logger.verbose(`Skipping agent file without frontmatter: ${entry.name}`);
          continue;
        }

        const { fields: frontmatter, body: agentBody } = parsed;
        const frontmatterName =
          typeof frontmatter['name'] === 'string' ? frontmatter['name'].trim() : '';
        const name = frontmatterName || entry.name.replace(/\.md$/, '');

        // Sanitize name to prevent path traversal in output paths
        if (!isSafeSkillName(name)) {
          logger.verbose(`Skipping agent with unsafe name: ${name}`);
          continue;
        }

        const agentProps = agentPropsFromFrontmatter(frontmatter, fullPath);
        if (!agentProps['description']) {
          logger.verbose(`Skipping agent without description: ${entry.name}`);
          continue;
        }

        if (agentBody) {
          agentProps['content'] = {
            type: 'TextContent',
            value: agentBody,
            loc: bodyLoc(fileContent, agentBody, fullPath),
          } as TextContent;
        }

        rememberMarkdownSource(agentProps, parsed, fullPath);
        agents[name] = { value: agentProps, source: fullPath };
        logger.verbose(`Auto-discovered agent: ${name} (from ${dir})`);
      } catch (error: unknown) {
        // A broken field must stop the build, not drop the agent quietly.
        if (error instanceof ResolveError) throw error;
        logger.verbose(`Skipping unreadable agent file: ${entry.name}`);
      }
    }
  } catch (error: unknown) {
    if (error instanceof ResolveError) throw error;
    // Directory doesn't exist or can't be read
  }
  return agents;
}

/**
 * Auto-discover agent .md files from local and universal directories
 * and inject them into the @agents block.
 *
 * Scans .promptscript/agents/ and optionally <universalDir>/agents/ for .md files
 * with YAML frontmatter. Each file becomes an agent entry.
 * Explicitly declared agents in .prs @agents blocks take precedence.
 */
export async function resolveNativeAgents(
  ast: Program,
  sourceFile: string,
  localPath?: string,
  options?: NativeSkillOptions
): Promise<Program> {
  if (!localPath) return ast;

  const logger = options?.logger ?? noopLogger;

  // Collect agents from discovery directories
  const allAgents: Record<string, Value> = {};
  const discoveredSources = new Map<string, string>();

  // Local agents first
  const localAgents = await discoverAgentFiles(resolve(localPath, 'agents'), logger);
  for (const [name, agent] of Object.entries(localAgents)) {
    allAgents[name] = agent.value;
    discoveredSources.set(name, agent.source);
  }

  // Universal agents (don't overwrite local)
  if (options?.universalDir) {
    const universalAgentsDir = await resolveUniversalDiscoveryDir(localPath, options, 'agents');
    if (universalAgentsDir) {
      const universalAgents = await discoverAgentFiles(universalAgentsDir, logger);
      for (const [name, agent] of Object.entries(universalAgents)) {
        if (!(name in allAgents)) {
          allAgents[name] = agent.value;
          discoveredSources.set(name, agent.source);
        }
      }
    }
  }

  // Find existing @agents block
  const agentsBlock = ast.blocks.find((b) => b.name === 'agents');
  const existingProperties =
    agentsBlock &&
    (agentsBlock.content.type === 'ObjectContent' || agentsBlock.content.type === 'MixedContent')
      ? agentsBlock.content.properties
      : {};
  const existingProvenance = ast.agentProvenance ?? [];
  const knownNames = new Set(existingProvenance.map((entry) => entry.name));
  const fallbackProvenance = Object.keys(existingProperties)
    .filter((name) => !knownNames.has(name))
    .map((name) => ({
      name,
      source: sourceFile,
      action: 'local' as const,
      loc: agentsBlock?.loc ?? { file: sourceFile, line: 1, column: 1, offset: 0 },
    }));

  if (Object.keys(allAgents).length === 0) {
    return fallbackProvenance.length > 0
      ? { ...ast, agentProvenance: [...existingProvenance, ...fallbackProvenance] }
      : ast;
  }

  const agentsContent: ObjectContent | MixedContent =
    agentsBlock &&
    (agentsBlock.content.type === 'ObjectContent' || agentsBlock.content.type === 'MixedContent')
      ? agentsBlock.content
      : {
          type: 'ObjectContent',
          properties: {},
          loc: { file: sourceFile, line: 1, column: 1 },
        };

  // Merge: existing agents take precedence over discovered ones
  const mergedProperties: Record<string, Value> = { ...allAgents };
  for (const [name, value] of Object.entries(agentsContent.properties)) {
    mergedProperties[name] = value;
  }

  // Check if anything actually changed
  const existingKeys = new Set(Object.keys(agentsContent.properties));
  const hasNewAgents = Object.keys(allAgents).some((k) => !existingKeys.has(k));
  const discoveredProvenance = Object.entries(allAgents)
    .filter(([name]) => !existingKeys.has(name))
    .map(([name]) => ({
      name,
      source: discoveredSources.get(name) ?? sourceFile,
      action: 'native' as const,
      loc: { file: discoveredSources.get(name) ?? sourceFile, line: 1, column: 1, offset: 0 },
    }));
  const nextProvenance = [...existingProvenance, ...fallbackProvenance, ...discoveredProvenance];
  if (!hasNewAgents) {
    return nextProvenance.length > existingProvenance.length
      ? { ...ast, agentProvenance: nextProvenance }
      : ast;
  }

  const updatedBlock: Block = {
    ...(agentsBlock ?? {
      type: 'Block' as const,
      name: 'agents',
      content: agentsContent,
      loc: { file: sourceFile, line: 1, column: 1, offset: 0 },
    }),
    content: {
      ...agentsContent,
      properties: mergedProperties,
    },
  };

  const placedBlock = placeMarkdownValues(updatedBlock);
  const updatedBlocks = agentsBlock
    ? ast.blocks.map((b) => (b === agentsBlock ? placedBlock : b))
    : [...ast.blocks, placedBlock];

  return {
    ...ast,
    blocks: updatedBlocks,
    agentProvenance: nextProvenance,
  };
}
