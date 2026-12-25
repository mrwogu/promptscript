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
  joinedPlaces,
  reconcileBlockBody,
  replacedText,
  ResolveError,
  sealedProperties,
  stripFrontmatterMarkerLines,
  stripLeadingHtmlMarker,
  valueToText,
  valueNodeToValue,
  findNodeOfType,
  isNodeOfType,
  skillTools,
  textField,
} from '@promptscript/core';
import type {
  Logger,
  Program,
  Block,
  BlockEntry,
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
  ObjectValueNode,
  ValueNode,
  TextPart,
} from '@promptscript/core';
import {
  changedPrsFields,
  fieldsWithoutSkillFiles,
  isFromSkillFile,
  partsOf,
  phaseToolsOf,
  writtenLoc,
  type NativeFile,
  isRecord,
  isValueNode,
  skillKeyOf,
  toFrontmatterValue,
} from './skill-prs-fields.js';
import { bodyLoc, makeObjectContent } from './ast-factory.js';
import {
  appendedContent,
  hasReplacedContent,
  composedToolNames,
  phaseTools,
  withPhaseTools,
  withAddedReferences,
  withAppendedContent,
} from './extended-content.js';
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
  into: FrontmatterString[]
): FrontmatterString[] {
  if (isCollection(node)) {
    for (const item of node.items) {
      collectStrings(isPair(item) ? item.value : item, sourceFile, frontmatter, into);
    }
  } else if (isScalar(node) && typeof node.value === 'string') {
    const block = getBlockTextLocation(node, sourceFile, frontmatter);
    into.push({
      value: node.value,
      loc: block ?? getNodeLocation(node, sourceFile, frontmatter),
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
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
      throw frontmatterError(
        `parameter name "${name}" must be a valid identifier`,
        sourceFile,
        location
      );
    }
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
  if (typeof value === 'string') return skillTools(value) ?? [];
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
          `or with ${extension}${where}, or add a default in SKILL.md.`,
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

/** The part of a skill text with its parameters filled, when any was. */
function filledSkillPart(
  part: TextPart,
  params: ParamDefinition[] | undefined,
  { args, how, placeOfArgument }: SkillFill
): TextPart | undefined {
  if (!params?.length) return undefined;
  // A default is no argument, so it stays with SKILL.md
  const placeOf = (name: string): SourceLocation | TextPart | undefined =>
    params.some((param) => param.name === name) && Object.hasOwn(args, name)
      ? placeOfArgument(name)
      : undefined;
  const replace = skillReplacer(params, args, how);
  const filled = replacedText(part, SKILL_VARIABLE_PATTERN, replace, placeOf);
  return filled.from ? filled : undefined;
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

/** The frontmatter strings, with the description as skill parameters fill it. */
function withFilledDescription(
  strings: SkillFrontmatterLocations['strings'],
  parsed: ParsedSkillMd,
  fill: SkillFill
): SkillFrontmatterLocations['strings'] {
  const written = strings.get('description')?.[0];
  if (!written || fill.waits) return strings;
  const { value, loc, exact } = written;
  const part = filledSkillPart({ text: value, loc, reshaped: !exact }, parsed.params, fill);
  if (!part) return strings;
  return new Map(strings).set('description', [{ ...written, value: part.text, part }]);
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

/** What fills the texts which one skill takes from its SKILL.md. */
interface SkillFill {
  /** The skill arguments written in .prs files. */
  readonly args: Record<string, Value>;
  readonly how: SkillInterpolation;
  readonly placeOfArgument: ArgumentPlace;
  /**
   * A file which uses this one can still give a missing value, so keep only the
   * place of the body. The final file reads SKILL.md again.
   */
  readonly waits: boolean;
}

function skillFill(
  parsed: ParsedSkillMd,
  args: Record<string, Value>,
  placeOfArgument: ArgumentPlace,
  how: SkillInterpolation,
  canWait: boolean
): SkillFill {
  return { args, how, placeOfArgument, waits: canWait && lacksArgument(parsed.params, args) };
}

function filledText(text: string, parsed: ParsedSkillMd, { args, how, waits }: SkillFill): string {
  return waits ? '' : interpolateSkillContent(text, parsed.params, args, how);
}

/** The body of a SKILL.md with its parameters filled. */
function filledBody(
  parsed: ParsedSkillMd,
  rawContent: string,
  skillMdPath: string,
  fill: SkillFill
): TextContent {
  const text = parsed.content;
  const loc = bodyLoc(rawContent, text, skillMdPath);
  const part = fill.waits ? undefined : filledSkillPart({ text, loc }, parsed.params, fill);
  return {
    type: 'TextContent',
    value: filledText(text, parsed, fill),
    loc: part ? { ...loc, [TEXT_PARTS]: [part] } : loc,
  };
}

/** The description of a SKILL.md, when no .prs file writes one. */
function filledDescription(
  parsed: ParsedSkillMd,
  written: Value | undefined,
  fill: SkillFill
): string | undefined {
  if (!parsed.description || (textField(written) ?? written) || fill.waits) return undefined;
  return filledText(parsed.description, parsed, fill);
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

function recordTemplateParams(
  skill: Record<string, Value>,
  composed: boolean,
  parsed: ParsedSkillMd,
  args: Record<string, Value>
): void {
  delete skill['__templateArgs'];
  if (composed) skill['__templateArgs'] = templateParams(parsed, args);
}

/** Parameters which put a `{{template}}` into the text of a SKILL.md. */
function templateParams(parsed: ParsedSkillMd, args: Record<string, Value>): string[] {
  return (parsed.params ?? [])
    .map((param) => param.name)
    .filter(
      (name) =>
        parsed.content.includes(`{{${name}}}`) && findNodeOfType(args[name]!, 'TemplateExpression')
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
  /** A file which uses this one reads its skills again, so that one warns about replaced values. */
  deferWarnings?: boolean;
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
  /** The file which is resolved. */
  sourceFile: string;
  /** The .prs value of a key. */
  prsValue: (key: string) => ValueNode | undefined;
  /** The tools of a skill with phases. */
  tools?: readonly string[] | undefined;
  /** The tools of all phases. */
  phaseTools: readonly string[];
}

/** The tools of a skill with phases, when they are not the ones of its file. */
function changedTools(
  tools: readonly string[] | undefined,
  native: readonly string[] = []
): Record<string, unknown> {
  const isChanged = tools !== undefined && JSON.stringify(tools) !== JSON.stringify(native);
  return isChanged ? { 'allowed-tools': tools } : {};
}

/**
 * The fields of a .prs file win over the ones of SKILL.md. Formatters copy the
 * raw SKILL.md frontmatter, so the values in it are replaced too, and a warning
 * names both places when they differ. A field that only the .prs file has is
 * added. The tools of a skill with phases are the ones of the file and of its
 * phases.
 */
function rawFrontmatterWithPrsValues(
  parsed: ParsedSkillMd,
  rawFrontmatter: string,
  skill: Record<string, Value>,
  importedContracts: ImportedContracts,
  source: SkillValueSource,
  logger: Logger
): FrontmatterUpdate {
  const values: Record<string, unknown> = {};

  const prsDescription = textField(skill['description']);
  if (prsDescription?.trim() && parsed.description?.trim() !== prsDescription.trim()) {
    values['description'] = prsDescription;
  }

  const written = frontmatterValues(rawFrontmatter);
  for (const key of CONTRACT_KEYS) {
    const contract = contractToWrite(
      skill[key],
      parsed[key] ?? {},
      written[key],
      importedContracts[key]
    );
    if (contract !== undefined) values[key] = contract;
  }

  const isWithPhases = source.tools !== undefined;
  const fields = changedPrsFields(
    isWithPhases ? { ...skill, allowedTools: null } : skill,
    written,
    {
      prsValue: source.prsValue,
      params: (parsed.params ?? []).map(({ name }) => name),
    }
  );
  const tools = changedTools(source.tools, parsed.allowedTools);
  const update = setFrontmatterValues(rawFrontmatter, { ...values, ...fields, ...tools });

  // A field that SKILL.md does not have replaces nothing, and neither do phases that only add tools.
  const replaced = {
    ...values,
    ...fields,
    ...(hasOtherTools(source, parsed.allowedTools) ? tools : {}),
  };
  const replacedKeys = Object.keys(replaced).filter((key) => Object.hasOwn(written, key));
  warnReplacedKeys(replacedKeys, written, update.text, parsed, source, logger);
  return update;
}

/** Whether a skill with phases has other tools than its file, without the ones phases added. */
function hasOtherTools(
  { tools, phaseTools }: SkillValueSource,
  native: readonly string[] = []
): boolean {
  const own = new Set(tools?.filter((tool) => !phaseTools.includes(tool) || native.includes(tool)));
  return (
    tools !== undefined &&
    (own.size !== new Set(native).size || native.some((tool) => !own.has(tool)))
  );
}

/** The contract to put in the frontmatter, or undefined when it stays as it is. */
function contractToWrite(
  prsValue: Value | undefined,
  nativeContract: Record<string, unknown>,
  writtenValue: unknown,
  importedContract: Record<string, unknown> | undefined
): Record<string, unknown> | undefined {
  const prsContract = contractFields(prsValue);
  if (prsContract === undefined) return undefined;
  // The contract of another SKILL.md, for example from a registry, is not a .prs one.
  if (importedContract && isSameContract(prsContract, importedContract)) return undefined;

  const written = isRecord(writtenValue) ? writtenValue : {};
  const contract = mergeContract(prsContract, nativeContract, written);
  return hasSameEntries(contract, written) ? undefined : contract;
}

function warnReplacedKeys(
  keys: readonly string[],
  native: Record<string, unknown>,
  updated: string,
  parsed: ParsedSkillMd,
  source: SkillValueSource,
  logger: Logger
): void {
  const current = frontmatterValues(updated);
  const lines = getSkillFrontmatterLocations(parsed)?.fields;
  for (const key of keys) {
    const name = skillKeyOf(key);
    const node = source.prsValue(name);
    const places = [...changedPlaces(node, native[key], current[key])];
    const prsPlaces = places.filter(([file]) => file.endsWith('.prs'));
    // The skill file of an import can give the value, so no .prs file has it
    const imported = prsPlaces.length === 0 ? places[0] : undefined;
    const only = prsPlaces.length === 1 ? prsPlaces[0] : undefined;
    // Of several files, the one which is resolved changed the value last
    const [file, line] = imported ??
      prsPlaces.find(([file]) => file === source.sourceFile) ??
      only ?? ['the .prs file'];
    const isPlural = ['inputs', 'outputs', 'allowedTools'].includes(name);
    const used = imported
      ? `the ${name} from ${file}.`
      : `the .prs ${name}. To use the one of SKILL.md, remove it from the .prs file.`;
    const nativeName = name === key ? '' : `${key} in `;
    const nativeLine = lines?.get(key)?.line;
    logger.warn(
      `Skill '${source.skillName}': ${name} in ${withLine(file, line)} ` +
        `${isPlural ? 'differ' : 'differs'} from ` +
        `${nativeName}${withLine(source.skillMdPath, nativeLine)}. Using ${used}`
    );
  }
}

function withLine(file: string, line: number | undefined): string {
  return line === undefined ? file : `${file}:${line}`;
}

/** The files in which the changed parts of a value are written, with the first line in each. */
function changedPlaces(
  node: ValueNode | undefined,
  previous: unknown,
  current: unknown
): ReadonlyMap<string, number> {
  const places = new Map<string, number>();
  if (!node || JSON.stringify(previous) === JSON.stringify(current)) return places;
  if (node.type === 'ObjectValueNode' && isRecord(current)) {
    const before = isRecord(previous) ? previous : {};
    for (const { name, value } of node.fields) {
      // Written by the merge of an @extend, not by the user.
      if (name === '__layerTrace') continue;
      for (const [file, line] of changedPlaces(value, before[name], current[name])) {
        if (!places.has(file)) places.set(file, line);
      }
    }
  }
  if (places.size === 0) {
    const { file, line } = authoredLoc(node);
    places.set(file, line);
  }
  return places;
}

/** The place of a value. One read from SKILL.md is placed in the project, but written in that file. */
function authoredLoc(node: ValueNode): SourceLocation {
  const written = writtenLoc(node);
  return basename(written.file) === 'SKILL.md' ? written : node.loc;
}

/** The block with a canonical body which has the values of its content. */
function reconciledBlock(block: Block | undefined): Block | undefined {
  if (!block) return undefined;
  const body = block.canonicalBody ?? blockContentToBody(block.content);
  return { ...block, canonicalBody: reconcileBlockBody(body, block.content) };
}

/** The value of each key of the skills of a reconciled block, with its place. */
function skillValueNodes(
  block: Block | undefined
): (skill: string, key: string) => ValueNode | undefined {
  return (skill, key) => fieldValue(skillNode(block, skill), key);
}

/** The block with another value for one of its skills. */
function withSkillNode(block: Block, name: string, value: ValueNode): Block {
  const body = block.canonicalBody!;
  const entries = body.entries.map((entry) =>
    entry.type === 'FieldEntry' && entry.name === name ? { ...entry, value } : entry
  );
  return { ...block, canonicalBody: { ...body, entries } };
}

/**
 * A skill with only the fields which count over the ones of its `SKILL.md`, or undefined when it
 * has no others. A sealed field stays.
 */
function ownSkill(
  skill: Record<string, Value>,
  node: ValueNode | undefined,
  native: NativeFile
): { skill: Record<string, Value>; node: ValueNode } | undefined {
  if (node?.type !== 'ObjectValueNode') return undefined;
  const sealed = sealedProperties(skill['sealed']);
  const changed = fieldsWithoutSkillFiles(node, native, (key) => sealed.has(key));
  const isComposed = Array.isArray(skill['__composedFrom']) && !sealed.has('allowedTools');
  if (changed.size === 0 && !isComposed) return undefined;
  const phases = phaseToolsOf(fieldValue(node, 'allowedTools'), native.phaseTools);

  const entries = Object.entries(skill).flatMap(([key, value]): [string, Value][] => {
    if (!changed.has(key)) return [[key, value]];
    const kept = changed.get(key);
    return kept ? [[key, valueNodeToValue(kept)]] : [];
  });
  const fields = node.fields.flatMap((field) => {
    if (!changed.has(field.name)) return [field];
    const value = changed.get(field.name);
    return value ? [{ ...field, value }] : [];
  });
  const own = Object.fromEntries(entries);
  return { skill: isComposed ? withPhaseTools(own, phases) : own, node: { ...node, fields } };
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
  original: string;
  text: string;
  edits: readonly FrontmatterEdit[];
  /** Set when the whole frontmatter was printed again. The edits are then ranges of `text`. */
  printedAgain?: boolean;
  /**
   * Set for a SKILL.md of the project itself, which no exclude covers. The text of a project which
   * extends an imported skill stays one text of the project, also with a field of its `.prs` file
   * in it.
   */
  isOwnFile?: boolean;
}

/** A text of another place which is written into the text at `written`. */
function insertedPart(text: string, written: SourceLocation, loc: SourceLocation): TextPart {
  const edits = [{ at: 0, length: text.length, sourceLength: 0, loc }];
  return { text, loc: written, from: { part: { text: '', loc: written }, edits } };
}

/** A text in printed frontmatter, with the place of the value it is printed from. */
interface PrintedText {
  start: number;
  end: number;
  loc: SourceLocation;
}

/** The place of a key. A skill file is only known by the texts of its values. */
function keyLoc(name: string, node: ObjectValueNode): SourceLocation {
  const field = node.fields.find((candidate) => candidate.name === name);
  if (!field) return node.loc;
  return isFromSkillFile(field.value) ? firstTextLoc(field.value) : field.loc;
}

function firstTextLoc(node: ValueNode): SourceLocation {
  const [first] = partsOf(node);
  return first ? firstTextLoc(first) : writtenLoc(node);
}

/** The element of a list which has a text. The list which is printed has no blank or equal ones. */
function elementOf(node: ValueNode, printed: unknown): ValueNode | undefined {
  if (node.type !== 'ArrayValueNode' || !isScalar(printed)) return undefined;
  const text = String(printed.value).trim();
  return node.elements.find(({ value }) => textOf(valueNodeToValue(value)).trim() === text)?.value;
}

/**
 * The texts of a printed value, each with the place where its own part of the value is written.
 * Several files can write parts of one list or object.
 */
function printedTexts(printed: unknown, node: ValueNode): PrintedText[] {
  if (isScalar(printed)) return printedScalar(printed, writtenLoc(node));
  if (isSeq(printed)) {
    return printed.items.flatMap((item) => printedTexts(item, elementOf(node, item) ?? node));
  }
  const pairs = isMap(printed) ? printed.items : [];
  return pairs.flatMap(({ key, value }) => {
    const name = isScalar(key) ? String(key.value) : '';
    const isObject = node.type === 'ObjectValueNode';
    return [
      ...printedScalar(key, isObject ? keyLoc(name, node) : writtenLoc(node)),
      ...printedTexts(value, fieldValue(node, name) ?? node),
    ];
  });
}

function printedScalar(printed: unknown, loc: SourceLocation): PrintedText[] {
  const range = isScalar(printed) ? printed.range : undefined;
  return range ? [{ start: range[0], end: range[1], loc }] : [];
}

/** The parts of a .prs value in raw frontmatter, which starts there at `offset`. */
function valueParts(
  edit: FrontmatterEdit,
  offset: number,
  root: unknown,
  node: ValueNode,
  toPart: (text: string, loc: SourceLocation) => TextPart
): TextPart[] {
  const pair = isMap(root)
    ? root.items.find((item) => isScalar(item.key) && item.key.value === edit.key)
    : undefined;
  const parts: TextPart[] = [];
  let position = 0;
  for (const { start, end, loc } of printedTexts(pair?.value, node)) {
    parts.push(
      toPart(edit.text.slice(position, start - offset), node.loc),
      toPart(edit.text.slice(start - offset, end - offset), loc)
    );
    position = end - offset;
  }
  parts.push(toPart(edit.text.slice(position), node.loc));
  return parts.filter(({ text }) => text !== '');
}

/**
 * The parts of raw frontmatter in which .prs values replaced the ones of
 * SKILL.md. The new values are placed in the .prs files, and the text around
 * them where SKILL.md writes it.
 */
function rawFrontmatterParts(
  update: FrontmatterUpdate,
  written: SourceLocation,
  holder: SourceLocation,
  { description, value }: PrsValuePlaces
): TextPart[] | undefined {
  const { original, text, edits, printedAgain, isOwnFile } = update;
  if (edits.length === 0) return undefined;

  const originalPart = (start: number, end?: number): TextPart => {
    if (printedAgain) return { text: text.slice(start, end), loc: written, reshaped: true };
    const lines = original.slice(0, start).split('\n');
    const line = written.line + lines.length - 1;
    const column = lines.at(-1)!.length + 1;
    return { text: original.slice(start, end), loc: { file: written.file, line, column } };
  };
  const prsPart = (part: string, loc: SourceLocation): TextPart =>
    isOwnFile ? { text: part, loc, reshaped: true } : insertedPart(part, written, loc);
  const root = parseDocument(text).contents;
  const parts: TextPart[] = [];
  let position = 0;
  let offset = 0;
  for (const edit of edits) {
    parts.push(originalPart(position, edit.start));
    offset += edit.start - position;
    const node = value(edit.key);
    if (edit.key === 'description' && description && !printedAgain) {
      parts.push(quotedPart(description, edit.text));
    } else {
      parts.push(
        ...(node
          ? valueParts(edit, offset, root, node, prsPart)
          : [{ text: edit.text, loc: written, reshaped: true }])
      );
    }
    position = edit.end;
    offset += edit.text.length;
  }
  parts.push(originalPart(position));
  // Without a part in it, the file of the text would hold text of other files only
  if (isOwnFile && parts.every(({ loc }) => loc.file !== holder.file)) {
    parts.push({ text: '', loc: holder });
  }
  return parts;
}

/** Where the .prs values of a skill are written. */
interface PrsValuePlaces {
  description: TextPart | undefined;
  /** The value of a frontmatter key. */
  value: (key: string) => ValueNode | undefined;
}

/**
 * The part of a description written as a double quoted string, so that each
 * character of it keeps its own line and column.
 */
function quotedPart(description: TextPart, quoted: string): TextPart {
  // The opening quote, then every character which needs an escape
  const edits = [{ at: 0, length: 1, sourceLength: 0 }];
  let at = 1;
  for (const character of description.text) {
    const written = JSON.stringify(character).slice(1, -1);
    if (written !== character) {
      edits.push({ at, length: written.length, sourceLength: character.length });
    }
    at += written.length;
  }
  return { text: quoted, loc: description.loc, from: { part: description, edits } };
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

function isSameContract(first: Record<string, unknown>, second: Record<string, unknown>): boolean {
  const names = Object.keys(first);
  return (
    names.length === Object.keys(second).length &&
    names.every((name) => Object.hasOwn(second, name) && isSameField(first[name], second[name]))
  );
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
  nativeContract: Record<string, unknown>,
  written: Record<string, unknown>
): Record<string, unknown> {
  const contract = createSafeRecord<unknown>();
  for (const [name, field] of Object.entries(prsContract)) {
    const original = Object.hasOwn(written, name) ? written[name] : undefined;
    if (!isRecord(original) || !isSameField(field, nativeContract[name])) {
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
  original: string,
  values: Record<string, unknown>
): FrontmatterUpdate {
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
    if (isRecord(written) && hasSameEntries(expected, written)) return { original, text, edits };
  }

  for (const [key, value] of Object.entries(values)) {
    document.set(key, document.createNode(value, { aliasDuplicateObjects: false }));
  }
  const printed = document.toString({ lineWidth: 0 }).trimEnd();
  return {
    original,
    text: printed,
    edits: printedRanges(printed, Object.keys(values)),
    printedAgain: true,
  };
}

/** Where the values of the given keys are in frontmatter which was printed again. */
function printedRanges(text: string, keys: readonly string[]): FrontmatterEdit[] {
  const root = parseDocument(text).contents;
  const edits: FrontmatterEdit[] = [];
  for (const item of isMap(root) ? root.items : []) {
    const range = isNode(item.value) ? item.value.range : undefined;
    if (!range || !isScalar(item.key) || !keys.includes(String(item.key.value))) continue;
    const [start, end] = range;
    edits.push({ key: String(item.key.value), start, end, text: text.slice(start, end) });
  }
  return edits;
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

type ImportedContracts = Pick<ParsedSkillMd, (typeof CONTRACT_KEYS)[number]>;

/**
 * The contracts that the skill took from the SKILL.md of an import, when it is
 * not the file that is read now. A contract written in a .prs file is left out,
 * also when it is the same.
 */
async function readImportedContracts(
  skill: Record<string, Value>,
  skillMdPath: string,
  node: ValueNode | undefined
): Promise<ImportedContracts> {
  const file = nativeSkillFile(skill);
  if (file === null || file === skillMdPath || !(await fileExists(file))) return {};
  const parsed = parseSkillMd(await readFile(file, 'utf-8'), file);
  const contracts: ImportedContracts = {};
  for (const key of CONTRACT_KEYS) {
    if (parsed[key] && !isWrittenOutside(fieldValue(node, key), file)) contracts[key] = parsed[key];
  }
  return contracts;
}

/**
 * An imported skill whose file is not read again, for example because a .prs file replaced
 * its body. The .prs fields win over its frontmatter too. Undefined when nothing changes.
 */
async function importedSkillWithPrsValues(
  skillName: string,
  skill: Record<string, Value>,
  sourceFile: string,
  valueNode: (skill: string, key: string) => ValueNode | undefined,
  logger: Logger
): Promise<
  { skill: Record<string, Value>; update: FrontmatterUpdate; loc: SourceLocation } | undefined
> {
  const current = skill['__rawFrontmatter'];
  const node = valueNode(skillName, '__rawFrontmatter');
  if (typeof current !== 'string' || !node) return undefined;
  const loc = writtenLoc(node);
  try {
    // Another layer can have written its values before
    const raw = (await nativeFrontmatter(loc.file)) ?? current;
    const parsed = parseSkillMd(`---\n${raw}\n---\n`, loc.file);
    const source: SkillValueSource = {
      skillName,
      skillMdPath: loc.file,
      sourceFile,
      prsValue: (key) => valueNode(skillName, key),
      tools: composedTools(skill),
      phaseTools: composedToolNames(skill),
    };
    const update = rawFrontmatterWithPrsValues(parsed, raw, skill, {}, source, logger);
    if (update.text === current && update.edits.length === 0) return undefined;
    return { skill: { ...skill, __rawFrontmatter: update.text }, update, loc };
  } catch (error: unknown) {
    throw skillLoadError(error, skillName, loc.file);
  }
}

async function nativeFrontmatter(file: string): Promise<string | undefined> {
  const content = await readFile(file, 'utf-8').catch(() => undefined);
  return content === undefined ? undefined : parseSkillMd(content, file).rawFrontmatter;
}

/** The tools of a skill with the phases of an inline `@use`. */
function composedTools(skill: Record<string, Value>): string[] | undefined {
  return Array.isArray(skill['__composedFrom']) ? skillTools(skill['allowedTools']) : undefined;
}

/** The canonical value of a skill in the skills block. */
function skillNode(block: Block | undefined, name: string): ValueNode | undefined {
  return entryValue(block?.canonicalBody?.entries ?? [], name);
}

/** The value of a field of a body. A field which is written again replaces the one before. */
function entryValue(entries: readonly BlockEntry[], name: string): ValueNode | undefined {
  const entry = [...entries]
    .reverse()
    .find((candidate) => candidate.type === 'FieldEntry' && candidate.name === name);
  return entry?.type === 'FieldEntry' ? (entry.value as ValueNode) : undefined;
}

function fieldValue(node: ValueNode | undefined, name: string): ValueNode | undefined {
  if (node?.type !== 'ObjectValueNode') return undefined;
  return [...node.fields].reverse().find((field) => field.name === name)?.value;
}

/** Whether a text of the value is written in another file than the given one. */
function isWrittenOutside(node: ValueNode | undefined, file: string): boolean {
  if (node === undefined) return false;
  if (node.type === 'ObjectValueNode') {
    return node.fields.some((field) => isWrittenOutside(field.value, file));
  }
  if (node.type === 'ArrayValueNode') {
    return node.elements.some((element) => isWrittenOutside(element.value, file));
  }
  const written = writtenLoc(node);
  const isText = node.type !== 'ScalarValueNode' || typeof node.value === 'string';
  return isText && written.file !== file;
}

/** The paths of a list which `.prs` files write. The ones of another skill file are left out. */
function prsPaths(node: ValueNode | undefined): string[] {
  const elements = node?.type === 'ArrayValueNode' ? node.elements : [];
  return elements
    .filter(({ value }) => !isFromSkillFile(value))
    .map(({ value }) => textOf(valueNodeToValue(value)));
}

/**
 * The `references` and `scripts` of a SKILL.md for the skill, with the ones of `.prs` files after
 * them. The lists of a skill which was read from this file before hold the ones of the file, with
 * the changes of the layers above it.
 */
function nativeLists(
  { references, scripts }: ParsedSkillMd,
  file: string,
  skill: Record<string, Value>,
  { blockFile, prsValue }: Pick<SkillValueSource, 'prsValue'> & { blockFile: string }
): Record<string, Value> {
  const readBefore = nativeSkillFile(skill) === file;
  const reads = (key: string): boolean => !readBefore || skill[key] === undefined;
  const paths = prsPaths(prsValue('references'));
  return {
    ...(references &&
      reads('references') &&
      withAddedReferences(references, file, skill, { paths, blockFile })),
    ...(scripts &&
      reads('scripts') && {
        scripts: [...new Set([...scripts, ...prsPaths(prsValue('scripts'))])],
      }),
  };
}

/** The SKILL.md a skill's content was already read from, if any. */
function nativeSkillFile(skill: Record<string, Value>): string | null {
  const content = skill['content'];
  if (typeof content !== 'object' || content === null || Array.isArray(content)) return null;
  const loc = (content as { loc?: { file?: unknown } }).loc;
  return typeof loc?.file === 'string' && basename(loc.file) === 'SKILL.md' ? loc.file : null;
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
  const warnings = options?.deferWarnings === true ? noopLogger : logger;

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

  /** The directories with the skills of the project itself. */
  const ownDirectories = [
    ...(localPath ? [resolve(localPath, 'skills')] : []),
    ...(universalSkillsDir ? [universalSkillsDir] : []),
  ];

  if (!isSkillsDir && localPath) {
    for (const dir of ownDirectories) {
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
  const nativeLocations = new Map<string, Map<string, SourceLocation>>();
  const frontmatterUpdates = new Map<string, FrontmatterUpdate>();
  let ownBlock = reconciledBlock(skillsBlock);
  let valueNode = skillValueNodes(ownBlock);
  const nativeStrings = new Map<string, SkillFrontmatterLocations['strings']>();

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

    let skillObj = skillValue as Record<string, Value>;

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
          const writesContent = skillObj['content'] !== undefined;
          if (copy && !writesContent && !(await fileExists(other))) return copy;
          return other;
        })();

    const found = skillMdPath ? await fileExists(skillMdPath) : false;
    if (!found) {
      if (isWrittenInPrs(skillObj)) options?.onInlineSkill?.(skillName);
      const imported = await importedSkillWithPrsValues(
        skillName,
        skillObj,
        sourceFile,
        valueNode,
        warnings
      );
      if (imported) {
        updatedProperties[skillName] = imported.skill;
        frontmatterUpdates.set(skillName, imported.update);
        nativeLocations.set(skillName, new Map([['__rawFrontmatter', imported.loc]]));
        hasUpdates = true;
      }
      continue;
    }

    if (skillMdPath) {
      const rawContent = await readSkillFile(skillMdPath, logger);
      if (rawContent === undefined) {
        if (isWrittenInPrs(skillObj)) options?.onInlineSkill?.(skillName);
        continue;
      }

      try {
        if (isGeneratedSkill(skillMdPath, rawContent, options?.isGeneratedCopy)) {
          logger.verbose(`Ignoring generated SKILL.md for skill '${skillName}': ${skillMdPath}`);
          if (isWrittenInPrs(skillObj)) options?.onInlineSkill?.(skillName);
          continue;
        }

        options?.onSkillSource?.(skillMdPath, skillName, appendedContent(skillObj) !== undefined);
        const parsed = parseSkillMd(rawContent, skillMdPath);
        const frontmatterLocations = getSkillFrontmatterLocations(parsed);

        const isOwnFile = ownDirectories.some((directory) => isInside(directory, skillMdPath));
        const own = ownSkill(skillObj, skillNode(ownBlock, skillName), {
          file: skillMdPath,
          isOwnFile,
          phaseTools: { only: phaseTools(skillObj) ?? [], all: composedToolNames(skillObj) },
        });
        if (own) {
          skillObj = own.skill;
          ownBlock = withSkillNode(ownBlock!, skillName, own.node);
          valueNode = skillValueNodes(ownBlock);
        }

        // Update skill with native content
        const updatedSkill: Record<string, Value> = { ...skillObj };

        const composed = skillName === picked;
        const fill = skillFill(
          parsed,
          extractSkillArgs(skillObj),
          argumentPlace((key) => valueNode(skillName, key)),
          {
            skill: skillName,
            deferred: options?.deferTemplates === true,
            composedIn: composed ? extendIn : undefined,
          },
          options?.deferParams === true && !composed
        );

        const readsBody = !hasReplacedContent(skillObj);
        // The composition checks these after it binds the arguments of its `@use`.
        recordTemplateParams(updatedSkill, composed && readsBody, parsed, fill.args);

        // Use native content (with interpolation if params defined). The content of an
        // @extend is an overlay on it, so it stays, and what one appended goes after it.
        if (parsed.content && readsBody) {
          const body = filledBody(parsed, rawContent, skillMdPath, fill);
          updatedSkill['content'] = withAppendedContent(body, skillObj);
        }

        // Use native description only as fallback when not set in .prs
        // Also interpolate description if it has template vars
        const description = filledDescription(parsed, skillObj['description'], fill);
        if (description !== undefined) updatedSkill['description'] = description;

        if (parsed.params !== undefined && !Object.hasOwn(skillObj, 'params')) {
          updatedSkill['params'] = parsed.params as unknown as Value;
        }
        if (parsed.inputs !== undefined && !Object.hasOwn(skillObj, 'inputs')) {
          updatedSkill['inputs'] = parsed.inputs as unknown as Value;
        }
        if (parsed.outputs !== undefined && !Object.hasOwn(skillObj, 'outputs')) {
          updatedSkill['outputs'] = parsed.outputs as unknown as Value;
        }
        Object.assign(
          updatedSkill,
          nativeLists(parsed, skillMdPath, skillObj, {
            blockFile: skillsBlock?.loc.file ?? sourceFile,
            prsValue: (key) => valueNode(skillName, key),
          })
        );
        if (parsed.compatibility !== undefined && !Object.hasOwn(skillObj, 'compatibility')) {
          updatedSkill['compatibility'] = parsed.compatibility;
        }
        if (parsed.metadata !== undefined && !Object.hasOwn(skillObj, 'metadata')) {
          updatedSkill['metadata'] = parsed.metadata as unknown as Value;
        }
        const addedTools = phaseTools(skillObj);
        if (parsed.allowedTools !== undefined && !Object.hasOwn(skillObj, 'allowedTools')) {
          updatedSkill['allowedTools'] = parsed.allowedTools as unknown as Value;
        } else if (addedTools?.length) {
          updatedSkill['allowedTools'] = [
            ...new Set([...(parsed.allowedTools ?? []), ...addedTools]),
          ];
        }

        if (parsed.rawFrontmatter !== undefined) {
          const update = rawFrontmatterWithPrsValues(
            parsed,
            parsed.rawFrontmatter,
            skillObj,
            await readImportedContracts(skillObj, skillMdPath, skillNode(ownBlock, skillName)),
            {
              skillName,
              skillMdPath,
              sourceFile,
              prsValue: (key) => valueNode(skillName, key),
              tools: composedTools(updatedSkill),
              phaseTools: composedToolNames(skillObj),
            },
            warnings
          );
          frontmatterUpdates.set(skillName, {
            ...update,
            isOwnFile,
          });
          updatedSkill['__rawFrontmatter'] = update.text;
        }

        // Set license from SKILL.md frontmatter if present
        if (parsed.license !== undefined && !skillObj['license']) {
          updatedSkill['license'] = parsed.license;
        }

        if (frontmatterLocations) {
          nativeStrings.set(
            skillName,
            withFilledDescription(frontmatterLocations.strings, parsed, fill)
          );
        }
        nativeLocations.set(
          skillName,
          frontmatterValueLocations(skillObj, updatedSkill, frontmatterLocations, skillMdPath)
        );

        // Discover resource files alongside SKILL.md
        const skillDir = dirname(skillMdPath);
        const resources = await discoverSkillResources(skillDir, logger, [skillMdPath]);

        // Merge existing, skill-specific, and shared resources.
        const allResources: SkillResource[] = [];
        const existingResources = updatedSkill['resources'];
        if (Array.isArray(existingResources)) {
          for (const value of existingResources) {
            if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
            const resource = value as Record<string, Value>;
            const relativePath = resource['relativePath'];
            const content = resource['content'];
            if (typeof relativePath !== 'string' || typeof content !== 'string') continue;
            const origin = resource['origin'];
            const executable = resource['executable'];
            allResources.push({
              relativePath,
              content,
              ...(typeof origin === 'string' ? { origin } : {}),
              ...(typeof executable === 'boolean' ? { executable } : {}),
            });
          }
        }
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

        updatedProperties[skillName] = updatedSkill;
        hasUpdates = true;
      } catch (error: unknown) {
        throw skillLoadError(error, skillName, skillMdPath);
      }
    }
  }

  if (!hasUpdates) {
    return ast;
  }

  // Create updated skills block
  const updatedSkillsBlock: Block = {
    ...(ownBlock ?? {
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
): Map<string, SourceLocation> {
  const result = new Map<string, SourceLocation>([
    // The raw frontmatter starts on the line after the opening delimiter
    [
      '__rawFrontmatter',
      { file: skillMdPath, line: (locations?.frontmatter.line ?? 1) + 1, column: 1 },
    ],
  ]);
  for (const [skillKey, yamlKey] of FRONTMATTER_KEYS) {
    const location = locations?.blocks.get(yamlKey) ?? locations?.fields.get(yamlKey);
    if (location && updated[skillKey] !== declared[skillKey]) result.set(skillKey, location);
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
  used: Set<FrontmatterString> = new Set()
): ValueNode {
  const place = <T extends { value: ValueNode }>(item: T): T => ({
    ...item,
    value: placeInSkillFile(item.value, written, strings, used),
  });
  const isEmpty =
    (node.type === 'ObjectValueNode' && node.fields.length === 0) ||
    (node.type === 'ArrayValueNode' && node.elements.length === 0);
  // An empty value has no texts, so it has the place itself
  if (isEmpty) return { ...node, loc: { ...node.loc, [TEXT_PARTS]: [{ text: '', loc: written }] } };
  if (node.type === 'ObjectValueNode') return { ...node, fields: node.fields.map(place) };
  if (node.type === 'ArrayValueNode') return { ...node, elements: node.elements.map(place) };
  if (node.type !== 'ScalarValueNode' || typeof node.value !== 'string') return node;
  const value = node.value;
  // Equal strings are matched in the order in which they are written
  const equal = strings.filter((string) => string.value.trim() === value.trim());
  // An item of a comma separated list is written inside the string of the list
  const found =
    equal.find((string) => !used.has(string)) ??
    equal[0] ??
    strings.find((string) => string.value.includes(value));
  if (found) used.add(found);
  const part = found?.part ?? {
    text: value,
    loc: found?.loc ?? written,
    reshaped: found?.exact === false,
  };
  return { ...node, loc: { ...node.loc, [TEXT_PARTS]: [part] } };
}

/** What a text in a list is, or the items of a list which is written as one text. */
function writtenItems(text: string): string[] {
  return [text.trim(), ...(skillTools(text) ?? [])];
}

/**
 * A list read from SKILL.md, in which the items that phases and `.prs` files added keep their
 * places. An item which the file has too has both.
 */
function withItemPlaces(
  list: ValueNode,
  before: ValueNode | undefined,
  strings: readonly FrontmatterString[] = []
): ValueNode {
  if (list.type !== 'ArrayValueNode' || before?.type !== 'ArrayValueNode') return list;
  const elements = list.elements.map((element) => {
    const item = textOf(valueNodeToValue(element.value));
    const added = before.elements.find(({ value }) => textOf(valueNodeToValue(value)) === item);
    if (!added) return element;
    const isInFile = strings.some(({ value }) => writtenItems(value).includes(item.trim()));
    const loc = isInFile ? joinedPlaces(element.value.loc, [added.value.loc]) : added.value.loc;
    return { ...element, value: { ...element.value, loc }, loc };
  });
  return { ...list, elements };
}

/** The fields of a skill whose items are texts, by their frontmatter keys. */
const ITEM_FIELDS: ReadonlyMap<string, string> = new Map([
  ['references', 'references'],
  ['scripts', 'scripts'],
  ['compatibility', 'compatibility'],
  ['metadata', 'metadata'],
  ['allowedTools', 'allowed-tools'],
]);

/**
 * A list or object of a `.prs` file which wins over the one of SKILL.md. An item which SKILL.md
 * has too is also at its place there.
 */
function withSkillFilePlaces(
  node: ValueNode,
  strings: readonly FrontmatterString[],
  written: SourceLocation
): ValueNode {
  const place = <T extends { value: ValueNode }>(item: T): T => {
    const value = withSkillFilePlaces(item.value, strings, written);
    if (value.type !== 'ScalarValueNode') return { ...item, value };
    const text = textOf(valueNodeToValue(value)).trim();
    const isInFile =
      text !== '' && strings.some((string) => writtenItems(string.value).includes(text));
    if (!isInFile) return item;
    const { loc } = placeInSkillFile(value, written, strings);
    return { ...item, value: { ...value, loc: joinedPlaces(value.loc, [loc]) } };
  };
  if (node.type === 'ArrayValueNode') return { ...node, elements: node.elements.map(place) };
  if (node.type === 'ObjectValueNode') return { ...node, fields: node.fields.map(place) };
  return node;
}

/** A field of a skill with its place in SKILL.md, when it comes from there. */
function placedField(
  value: ValueNode,
  name: string,
  before: ValueNode | undefined,
  locations: ReadonlyMap<string, SourceLocation>,
  strings: SkillFrontmatterLocations['strings'] | undefined
): ValueNode {
  const written = locations.get(name);
  if (!written) return before ?? value;
  const yamlKey = FRONTMATTER_KEYS.find(([key]) => key === name)?.[1];
  const texts = yamlKey ? strings?.get(yamlKey) : [];
  const node = createValueNode(valueNodeToValue(value), value.loc);
  return withItemPlaces(placeInSkillFile(node, written, texts), before, texts);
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

/**
 * The canonical body of the skills block, with the values read from SKILL.md
 * placed in that file, so that a finding in them names it.
 */
function withNativeLocations(
  block: Block,
  locations: ReadonlyMap<string, ReadonlyMap<string, SourceLocation>>,
  frontmatterUpdates: ReadonlyMap<string, FrontmatterUpdate>,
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
    const before = entryValue(block.canonicalBody?.entries ?? [], name);
    const placed = (field: string, value: ValueNode): ValueNode =>
      placedField(value, field, fieldValue(before, field), found, strings);
    return {
      ...node,
      fields: node.fields.map((field) => {
        const written = found.get(field.name);
        if (!written) {
          const texts = strings?.get(ITEM_FIELDS.get(field.name) ?? '');
          const raw = found.get('__rawFrontmatter');
          return texts && raw
            ? { ...field, value: withSkillFilePlaces(field.value, texts, raw) }
            : field;
        }
        const value = placed(field.name, field.value);
        if (field.name !== '__rawFrontmatter') return { ...field, value };
        const update = frontmatterUpdates.get(name);
        if (update === undefined) return { ...field, value };
        const parts = rawFrontmatterParts(update, written, field.value.loc, {
          description,
          value: (key) => {
            const source = fieldValue(node, skillKeyOf(key));
            return key === 'allowed-tools' && source ? placed('allowedTools', source) : source;
          },
        });
        if (!parts) return { ...field, value };
        return { ...field, value: { ...value, loc: { ...value.loc, [TEXT_PARTS]: parts } } };
      }),
    };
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
