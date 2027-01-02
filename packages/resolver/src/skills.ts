import type { Dirent } from 'node:fs';
import { readdir, access, lstat, realpath } from 'node:fs/promises';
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
  ONLY_FOR_FRONTMATTER_KEY,
  reconcileBlockBody,
  replacedText,
  ResolveError,
  SKILL_REPLACE_PROPERTY_NAMES,
  sealedProperties,
  stripFrontmatterMarkerLines,
  stripLeadingHtmlMarker,
  TEMPLATE_VARIABLE_PATTERN,
  valueToText,
  FilledText,
  BOUND_NAMES_KEY,
  FILE_PATH_KEY,
  FILE_VALUES_KEY,
  OTHER_FILES_KEY,
  valueNodeToValue,
  findNodeOfType,
  isTextContent,
  findSealedFileErrors,
  isPlainObject,
  type SkillSeal,
  isNodeOfType,
  skillTools,
  textField,
  type Logger,
  type Program,
  type Block,
  type MixedContent,
  type BlockContent,
  type ObjectContent,
  type Value,
  type TextContent,
  type ParamDefinition,
  type ParamType,
  type SkillContractField,
  type SourceLocation,
  type BlockBody,
  type ObjectFieldNode,
  type ValueNode,
  type TextCopy,
  type TextPart,
  frontmatterField,
  frontmatterValue,
  textList,
  normalizePath,
  checkComposedContentSize,
  wrapResolveError,
  definitionBases,
  skillReferenceFiles,
  withLayerTrace,
  changedOtherKeys,
  otherFields,
  findSealedMergeErrors,
} from '@promptscript/core';
import { compileGlob } from './glob-match.js';
import type { SkillOwners } from './skill-owners.js';
import { skillFileWarnings } from './skill-file-warnings.js';
import { hasLostExecutableBit } from './vendor-manifest.js';
import { isReservedKey, reservedKeyMessage } from './reserved-keys.js';
import {
  isOtherValue,
  SKILL_FIELD_NAMES,
  PRS_FIELDS,
  yamlKeyOf,
  changedPrsFields,
  isRecord,
  isValueNode,
  skillKeyOf,
  writtenLoc,
} from './skill-prs-fields.js';
import {
  boundNamesReplacer,
  fillFrontmatter,
  fillTexts,
  FIXED_FIELDS,
  quotedPart,
  slicePart,
} from './skill-frontmatter-fill.js';
import { bodyLoc, makeObjectContent } from './ast-factory.js';
import {
  cacheFilesIn,
  hasGitSegment,
  isRepositoryTarget,
  LinkRefusedError,
  isClosedToEditor as isOutOfRegistry,
  mayLookAt,
  mayReadPath,
  projectRefusal,
  readableTarget,
  isMissingFile,
} from './repository-files.js';
import {
  checkEditorTime,
  countFoundSkill,
  EditorLimitError,
  isEditorWork,
  readSourceText,
} from './editor-limits.js';
import {
  MAX_SMALL_FILE_BYTES,
  NotReadableFileError,
  readBoundedRegularFile,
  readRegularText,
} from './regular-file.js';
import {
  appendedContent,
  hasReplacedContent,
  IMPLICIT_SKILL_REFERENCE,
  removedNames,
  toolsWithFile,
  toolsWithoutPhases,
  withAddedReferences,
  withNativeSources,
  withOwnReferences,
  hasOnlyAppendedContent,
  isSameText,
  replacedSkillFile,
  textBefore,
  withFileBody,
  hasListsOf,
  recordListsFile,
  withoutOwnPhases,
} from './extended-content.js';
import {
  agentPropsFromFrontmatter,
  commandPropsFromFrontmatter,
  readTargetList,
} from './markdown-frontmatter.js';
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
  /** Mode is advisory for resources not explicitly listed as scripts. */
  modeAdvisory?: boolean;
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
  onlyFor?: string[];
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
  onlyFor?: string[];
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
 * @param onIgnored - Gets a warning for each metadata value which is no string, and the
 *   value is left out. Without it such a value is an error.
 * @returns Parsed skill metadata and content
 *
 * @internal
 */
export function parseSkillMd(
  content: string,
  sourceFile = '<skill>',
  onIgnored?: (warning: string) => void
): ParsedSkillMd {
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
      yamlFrontmatter.fieldValueLocations,
      onIgnored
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
      onlyFor: parsed.onlyFor,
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

/** For a skill file which is read again, or which another file replaces. */
const alreadyWarned = (): void => {};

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
  fieldValueLocations: ReadonlyMap<string, ReadonlyMap<string, SourceLocation>>,
  onIgnored?: (warning: string) => void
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
    fieldValueLocations.get('metadata'),
    onIgnored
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
    onlyFor: readTargetList(fields),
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

/** A name of a file somebody else wrote, without what could change the lines of a terminal. */
function oneLine(text: string): string {
  return text.replaceAll(/[\p{C}\p{Zl}\p{Zp}]/gu, '');
}

function parseMetadataField(
  fields: Record<string, unknown>,
  sourceFile: string,
  location: SourceLocation,
  valueLocations: ReadonlyMap<string, SourceLocation> | undefined,
  onIgnored?: (warning: string) => void
): Record<string, string> | undefined {
  if (!Object.hasOwn(fields, 'metadata')) return undefined;
  const value = fields['metadata'];
  if (!isRecord(value)) {
    throw frontmatterError('field "metadata" must be a mapping', sourceFile, location);
  }

  const metadata = createSafeRecord<string>();
  for (const [key, item] of Object.entries(value)) {
    if (typeof item !== 'string' && onIgnored) {
      const { line } = valueLocations?.get(key) ?? location;
      onIgnored(
        `${oneLine(sourceFile)}:${line}: metadata value "${oneLine(key)}" is not a string, so PromptScript does not read it.`
      );
      continue;
    }
    if (typeof item !== 'string') {
      throw frontmatterError(
        `metadata value "${oneLine(key)}" must be a string; quote scalar values (for example, 16 as "16")`,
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
  if (typeof value === 'string') return textList(skillTools(value));
  return readStringSequence(value, 'field "allowed-tools"', sourceFile, location);
}

/** @internal */
export function normalizeSafeRelativePath(value: string): string | undefined {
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

/**
 * Refuse a file in a folder of Git data.
 *
 * @param inFolder - The path in the skill folder. A link into such a folder leaves the skill.
 * @param written - The path for the message
 */
function assertOutsideGitFolder(
  inFolder: string | undefined,
  written: string,
  kind: 'references' | 'scripts',
  location: SourceLocation
): void {
  if (inFolder === undefined || !hasGitSegment(inFolder)) return;
  throw new ResolveError(`Unsafe path in ${kind}: ${written} - the .git folder is not allowed`, {
    ...location,
  });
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
  { skill, deferred = false, composedIn, filled = new FilledText() }: SkillInterpolation,
  placeOf?: ArgumentPlace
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
    const text = valueToText(value);
    const { loc } = params.find((param) => param.name === varName)!;
    const place = placeOf?.(varName) ?? loc;
    filled.add(text, varName, loc.file, 'loc' in place ? place.loc : place);
    return text;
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
): { fillPart: PartFill; fillOwn: PartFill } {
  // A default is no argument, so it stays with SKILL.md
  const placeOf = (name: string): SourceLocation | TextPart | undefined =>
    params?.some((param) => param.name === name) && Object.hasOwn(args, name)
      ? placeOfArgument(name)
      : undefined;
  const own = params?.length ? skillReplacer(params, args, how, placeOf) : undefined;
  const bound = boundNamesReplacer(skill);
  const fillOwn: PartFill = (part) =>
    own ? replacedText(part, SKILL_VARIABLE_PATTERN, own, placeOf) : part;
  return {
    fillOwn,
    fillPart: (part) => replacedText(fillOwn(part), TEMPLATE_VARIABLE_PATTERN, bound),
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
  /** Counts what parameters fill, for the whole resolution. */
  filled?: FilledText;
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
  const body = bodyOfFile(skill, file);
  if (body !== undefined) values['content'] = body;
  for (const key of [...FRONTMATTER_KEYS.map(([skillKey]) => skillKey), '__rawFrontmatter']) {
    if (!Object.hasOwn(skill, key)) continue;
    const isWritten = key !== '__rawFrontmatter' && before[key] === skill[key];
    const part = parts.get(key);
    if (part) {
      values[key] = part.filled;
    } else if (!isWritten || isFileValue(before, key)) {
      values[key] = skill[key]!;
    }
  }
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
  'onlyFor',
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
 * A compiled set of .skillignore rules for matching relative paths.
 */
interface SkillIgnoreRules {
  patterns: Array<{
    matches: (name: string) => boolean;
    matchPath: boolean;
    negated: boolean;
  }>;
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

    // A pattern with a slash, a trailing one too, is matched against the whole path
    patterns.push({ matches: compileGlob(pattern), matchPath: pattern.includes('/'), negated });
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

  for (const { matches, matchPath, negated } of rules.patterns) {
    const target = matchPath ? relPath : basename;
    if (matches(target)) {
      ignored = !negated;
    }
  }

  return ignored;
}

/**
 * Load and parse a .skillignore file from a skill directory.
 * Returns null if no .skillignore exists, or if it is a link without a target. One which can
 * not be read is an error, since the files which it leaves out would come into the output.
 */
async function loadSkillIgnore(
  skillDir: string,
  roots: readonly string[]
): Promise<SkillIgnoreRules | null> {
  const ignorePath = resolve(skillDir, '.skillignore');
  try {
    const target = await readableTarget(ignorePath, roots);
    const content = await readBoundedRegularFile(target, MAX_SMALL_FILE_BYTES, 'Skill ignore file');
    return parseSkillIgnore(content.toString('utf-8'));
  } catch (error) {
    if (error instanceof LinkRefusedError) throw error;
    if (error instanceof NotReadableFileError) throw new ResolveError(error.message);
    if (isMissingFile(error)) return null;
    const reason = error instanceof Error ? error.message : String(error);
    throw new ResolveError(`Cannot read the skill ignore file ${ignorePath}: ${reason}`);
  }
}

/**
 * Check if a skill name is safe (no path traversal characters).
 */
function isSafeSkillName(name: string): boolean {
  return !name.includes('..') && !name.includes('/') && !name.includes('\\');
}

/** Stop on a file of the project which is a link out of its repository. */
function assertProjectRead(path: string, projectRoot: string | undefined, registry?: string): void {
  const refusal = projectRefusal(path, registry, projectRoot);
  if (refusal !== undefined) throw new ResolveError(refusal);
}

/** No-op logger for when no logger is provided. */
const noopLogger: Logger = {
  verbose: () => {},
  debug: () => {},
  /* v8 ignore next 1 */
  warn: () => {},
};

/**
 * Every entry below a folder. Linked folders are not entered: the Node versions
 * do not agree on that in a recursive `readdir`.
 */
async function readFolderTree(folder: string): Promise<Dirent[]> {
  const found: Dirent[] = [];
  const pending = [folder];
  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    for (const entry of await readdir(next, { withFileTypes: true })) {
      found.push(entry);
      if (entry.isDirectory()) pending.push(resolve(next, entry.name));
    }
  }
  return found;
}

/**
 * Discover resource files in a skill directory (everything except SKILL.md).
 * Skips symlinks, validates paths against traversal, enforces size/count limits,
 * and rejects binary files.
 *
 * @param skillDir - Absolute path to the skill directory
 * @param logger - Optional logger for reporting skipped files
 * @param excludedPaths - Absolute paths to skip before applying aggregate limits
 * @param roots - Folders to which a linked `.skillignore` may lead, beside its own repository
 * @returns Array of resource files with relative paths and content
 */
export async function discoverSkillResources(
  skillDir: string,
  logger: Logger = noopLogger,
  excludedPaths: readonly string[] = [],
  roots: readonly string[] = []
): Promise<SkillResource[]> {
  // The listing comes first: a folder which can not be opened at all has no ignore file to report
  const entries = await readFolderTree(skillDir);
  const ignoreRules = await loadSkillIgnore(skillDir, roots);
  const resources: SkillResource[] = [];
  let totalSize = 0;

  // Resolve the real path of the skill directory to compare against
  const realSkillDir = await realpath(skillDir);
  const excludedResourcePaths = new Set([
    ...excludedPaths.map((path) => resolve(path)),
    ...cacheFilesIn(resolve(skillDir)),
  ]);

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
    if (pathSegments.some((s) => SKIP_DIRS.has(s)) || hasGitSegment(relPath)) continue;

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

      // The real path has to stay in the skill directory, outside Git data
      const realFullPath = await realpath(fullPath);
      if (
        !isInside(realSkillDir, realFullPath) ||
        realFullPath === realSkillDir ||
        hasGitSegment(relative(realSkillDir, realFullPath))
      ) {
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

      const content = await readSourceText(fullPath);

      // Reject binary files: null bytes are a strong indicator of binary content
      if (content.includes('\0')) {
        logger.verbose(`Skipping binary resource: ${relPath}`);
        totalSize -= fileStat.size; // Don't count rejected files
        continue;
      }

      resources.push({
        relativePath: relPathNormalized,
        content,
        origin: fullPath,
        executable: Boolean(fileStat.mode & 0o111) || hasLostExecutableBit(realFullPath),
        modeAdvisory: true,
      });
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

function assertFileSize(
  kind: 'Reference' | 'Script',
  size: number,
  path: string,
  location: SourceLocation
): void {
  if (size <= MAX_RESOURCE_SIZE) return;
  throw new ResolveError(
    `${kind} file exceeds ${MAX_RESOURCE_SIZE / 1_048_576}MB limit: ${path}`,
    location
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
    assertOutsideGitFolder(normalizedRef, ref, 'references', resourceLocation);
    if (!normalizedRef) {
      throw new ResolveError(`Unsafe path in references: ${ref} - path traversal not allowed`, {
        ...resourceLocation,
      });
    }

    const fullPath = resolve(basePath, normalizedRef);

    if (!mayLookAt(fullPath, basePath)) {
      throw new ResolveError(`Reference path escapes skill directory: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }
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
    if (!isRepositoryTarget(realFullPath, realBasePath)) {
      throw new ResolveError(`Reference path escapes skill directory: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }
    // Before the read, so a huge file is never in memory
    assertFileSize('Reference', referenceStat.size, normalizedRef, resourceLocation);

    let content: string;
    try {
      content = await readSourceText(fullPath);
    } catch {
      throw new ResolveError(`Reference file not found: ${normalizedRef}`, {
        ...resourceLocation,
      });
    }

    const size = Buffer.byteLength(content, 'utf-8');

    assertFileSize('Reference', size, normalizedRef, resourceLocation);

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

    resources.push({
      relativePath: normalizedRef,
      content,
      origin: fullPath,
      executable: Boolean(referenceStat.mode & 0o111) || hasLostExecutableBit(realFullPath),
      modeAdvisory: true,
    });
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
    assertOutsideGitFolder(normalizedScriptPath, scriptPath, 'scripts', resourceLocation);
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

    if (!mayLookAt(fullPath, basePath)) {
      throw new ResolveError(`Script path escapes skill directory: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }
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
    if (!isRepositoryTarget(realFullPath, realBasePath)) {
      throw new ResolveError(`Script path escapes skill directory: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }
    assertFileSize('Script', stat.size, normalizedScriptPath, resourceLocation);

    let content: string;
    try {
      content = await readSourceText(fullPath);
    } catch {
      throw new ResolveError(`Script file not found: ${normalizedScriptPath}`, {
        ...resourceLocation,
      });
    }

    // Check executable mode bits (any of user/group/other execute)
    const executable = Boolean(stat.mode & 0o111) || hasLostExecutableBit(realFullPath);

    const size = Buffer.byteLength(content, 'utf-8');

    assertFileSize('Script', size, normalizedScriptPath, resourceLocation);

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
   * Counts what parameters fill, for the whole resolution.
   *
   * @internal
   */
  filled?: FilledText;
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
  /** Project root for the rules of the registry folder. */
  registryProjectRoot?: string;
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
  /** The entry file reads the same SKILL.md files again, so it reports one which changes a seal. */
  deferSealErrors?: boolean;
  /** Another file imports this one, and reads the SKILL.md files of the project again. */
  isReadAgain?: boolean;
  /** Tells whether the project or someone else seals a skill. */
  owners?: SkillOwners;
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
   * Whether nobody changed the files of such a copy since they were generated. It goes with its
   * source then, so it is read only for a skill which a file declares.
   */
  isUneditedCopy?: (skillMdPath: string, content: string) => boolean;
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
  if (isClosedToEditor(candidate, options.registryProjectRoot)) return null;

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
 * @param options - `isGeneratedCopy` recognizes generated files without a marker
 * @returns True when the file is PromptScript output
 */
async function isGeneratedOutput(
  filePath: string,
  { isGeneratedCopy, registryProjectRoot }: NativeSkillOptions
): Promise<boolean> {
  if (isClosedToEditor(filePath, registryProjectRoot)) return false;
  try {
    return isGeneratedSkill(
      filePath,
      await readSourceText(filePath, readRegularText),
      isGeneratedCopy
    );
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

/**
 * Whether an editor may not even look into a file, since a link takes it out of the project. The
 * file stays a source then, and its reader reports the link.
 */
function isClosedToEditor(filePath: string, projectRoot: string | undefined): boolean {
  return isEditorWork() && projectRefusal(filePath, undefined, projectRoot) !== undefined;
}

/** Whether there is a SKILL.md. For an editor a link out of the project is one, see above. */
async function hasSkillFile(path: string, options: NativeSkillOptions): Promise<boolean> {
  return isClosedToEditor(path, options.registryProjectRoot) || (await fileExists(path));
}

/**
 * `hasSkillFile` for a file which can be one of the registry. A link in it which has no target is
 * no file, as for `prs`.
 */
async function hasSkillFileOf(path: string, pass: NativeSkillPass): Promise<boolean> {
  const { registryPath, options } = pass;
  const isClosed = isOutOfRegistry(path, registryPath, options.registryProjectRoot);
  return isClosed || (await hasSkillFile(path, options));
}

/** Whether a discovered SKILL.md is a copy of another source. */
async function isCopy(
  filePath: string,
  test: NativeSkillOptions['isCopyOfSource' | 'isUneditedCopy'],
  { registryProjectRoot }: NativeSkillOptions
): Promise<boolean> {
  if (!test || isClosedToEditor(filePath, registryProjectRoot)) return false;
  const content = await readSourceText(filePath, readRegularText).catch(() => undefined);
  return content !== undefined && test(filePath, content);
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
      .filter((name) => isSafeSkillName(name) && !hasGitSegment(name));
  } catch {
    return [];
  }
}

/**
 * Discover skill directories in a given base path, recursively.
 * Each subdirectory containing a SKILL.md is considered a skill.
 * The skill name is the immediate parent directory of SKILL.md.
 * Shallower skills take precedence over deeper ones with the same name.
 * An unedited copy does not, because the deeper one can be its source.
 *
 * @param basePath - Absolute path to the skills directory (e.g. .promptscript/skills/)
 * @returns Map of skill name → absolute directory path
 */
async function discoverSkillDirs(
  basePath: string,
  options: NativeSkillOptions
): Promise<Map<string, string>> {
  if (isEditorWork()) assertProjectRead(basePath, options.registryProjectRoot);
  const result = new Map<string, string>();

  // BFS: process all entries at each depth level before going deeper
  const queue: Array<{ dir: string; depth: number }> = [{ dir: basePath, depth: 0 }];

  while (queue.length > 0) {
    const { dir, depth } = queue.shift()!;

    for (const name of await skillSubdirectories(dir)) {
      checkEditorTime();
      const subDir = resolve(dir, name);
      await addSkillDir(result, name, subDir, options);

      // Queue subdirectories for later processing (but not too deep)
      if (depth < 3) {
        queue.push({ dir: subDir, depth: depth + 1 });
      }
    }
  }

  return result;
}

/** Take a directory for the name of its skill, when it holds one and the name is free. */
async function addSkillDir(
  found: Map<string, string>,
  name: string,
  directory: string,
  options: NativeSkillOptions
): Promise<void> {
  const skillMd = resolve(directory, 'SKILL.md');
  const isSkill =
    (await hasSkillFile(skillMd, options)) && !(await isGeneratedOutput(skillMd, options));
  // Shallower skills win — only set if not already discovered, except as an unedited copy
  const first = found.get(name);
  const isFree =
    !first || (await isCopy(resolve(first, 'SKILL.md'), options.isUneditedCopy, options));
  if (isSkill && isFree) {
    if (!first) countFoundSkill(skillMd);
    found.set(name, directory);
  }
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
  /** The lists which are not the ones of the SKILL.md, by their key in the frontmatter. */
  changedLists: Readonly<Record<string, readonly string[]>>;
  /** The tools which .prs files write for a skill with phases. */
  ownTools: readonly string[] | undefined;
}

/**
 * The fields of a .prs file win over the ones of SKILL.md. Formatters copy the
 * raw SKILL.md frontmatter, so the values in it are replaced too, and a warning
 * names both places when they differ. A field that only the .prs file has is
 * added. The tools of a skill with phases are the ones of the file and of its
 * phases. A removed reference is left out.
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
    parsed.description?.trim() !== prsDescription.trim()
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
  const isComposed = Array.isArray(skill['__composedFrom']);
  const fields = changedPrsFields(isComposed ? { ...skill, allowedTools: null } : skill, written, {
    isOfFile: (key) => isFileValue(skill, key),
    params: (parsed.params ?? []).map(({ name }) => name),
  });
  const flags = keptFlags(skill, written);
  const changed = {
    ...flags,
    ...values,
    ...fields,
    ...source.changedLists,
  };
  // No output has the list, and an older syntax version keeps the frontmatter as it is
  const outputFields = Object.fromEntries(
    Object.entries(changed).filter(([key]) => key !== ONLY_FOR_FRONTMATTER_KEY)
  );
  const update = { ...setFrontmatterValues(rawFrontmatter, outputFields), files };

  // Phases only add tools, so the ones which .prs files write are compared
  const { ownTools } = source;
  const native = skillTools(written['allowed-tools'] as Value);
  const isOther = hasOtherTools(ownTools, native);
  const tools = source.changedLists['allowed-tools'];
  const replaced = {
    ...values,
    ...(hasRemovedTools(tools, native) && { 'allowed-tools': tools }),
    ...fields,
    ...(isOther && { 'allowed-tools': ownTools }),
  };
  // A field that SKILL.md does not have replaces nothing.
  const replacedKeys = Object.keys(replaced).filter((key) => Object.hasOwn(written, key));
  const current = { ...frontmatterValues(update.text), ...replaced };
  warnReplacedKeys(replacedKeys, written, current, parsed, source, logger);
  const imported = Object.entries(flags).filter(([key]) => !Object.hasOwn(fields, key));
  warnEmptyFlags(Object.fromEntries(imported), written, parsed, source, logger);
  return update;
}

/** The flags which make a skill less open. They stay when another SKILL.md takes its place. */
const KEPT_FLAGS: Readonly<Record<string, boolean>> = {
  'disable-model-invocation': true,
  'user-invocable': false,
};

/** The flags which the replaced frontmatter of a skill has, and which have no value in the new one. */
function keptFlags(
  skill: Record<string, Value>,
  written: Record<string, unknown>
): Record<string, boolean> {
  const replaced = frontmatterValues(skill['__rawFrontmatter']);
  return Object.fromEntries(
    Object.entries(KEPT_FLAGS).filter(
      ([key, value]) => replaced[key] === value && (written[key] ?? '') === ''
    )
  );
}

/** Warns about a flag which the file names without a value, when the imported skill gives it. */
function warnEmptyFlags(
  flags: Record<string, boolean>,
  written: Record<string, unknown>,
  parsed: ParsedSkillMd,
  source: SkillValueSource,
  logger: Logger
): void {
  const lines = getSkillFrontmatterLocations(parsed)?.fields;
  for (const [key, value] of Object.entries(flags)) {
    if (!Object.hasOwn(written, key)) continue;
    logger.warn(
      `Skill '${source.skillName}': ${key} in ` +
        `${withLine(source.skillMdPath, lines?.get(key)?.line)} has no value. ` +
        `Using ${key}: ${value} from the imported skill.`
    );
  }
}

/** Whether a base removed a tool of the file. Then no .prs file has a list of its own. */
function hasRemovedTools(
  tools: readonly string[] | undefined,
  native: readonly string[] = []
): boolean {
  return tools !== undefined && native.some((tool) => !tools.includes(tool));
}

/** Whether `.prs` files write other tools than the ones of the file. */
function hasOtherTools(
  tools: readonly string[] | undefined,
  native: readonly string[] = []
): boolean {
  const own = new Set(tools);
  return (
    tools !== undefined &&
    (own.size !== new Set(native).size || native.some((tool) => !own.has(tool)))
  );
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
  native: Record<string, unknown>,
  current: Record<string, unknown>,
  parsed: ParsedSkillMd,
  source: SkillValueSource,
  logger: Logger
): void {
  const lines = getSkillFrontmatterLocations(parsed)?.fields;
  for (const key of keys) {
    const name = skillKeyOf(key);
    const node = source.prsValue(name);
    const places = [...changedPlaces(node, native[key], current[key])];
    const prsPlaces = places.filter(([file]) => file.endsWith('.prs'));
    // Of several files, the one which is resolved changed the value last. Without a .prs file
    // the skill file of an import gave the value.
    const place =
      prsPlaces.find(([path]) => path === source.sourceFile) ??
      (prsPlaces.length > 1 ? undefined : [...prsPlaces, ...places][0]);
    const [file, line] = place ?? ['the .prs file'];
    const isPlural = ['inputs', 'outputs', 'allowedTools'].includes(name);
    const used =
      basename(file) === 'SKILL.md'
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
    // The merge of an @extend writes the trace, not the user
    for (const { name, value } of node.fields.filter((field) => field.name !== '__layerTrace')) {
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

/** The parts of a list in raw frontmatter, each item at the place where it is written. */
function listParts(text: string, list: ValueNode | undefined, written: SourceLocation): TextPart[] {
  const parts: TextPart[] = [];
  let position = 0;
  for (const { value } of list?.type === 'ArrayValueNode' ? list.elements : []) {
    const name = textOf(valueNodeToValue(value));
    // Frontmatter which was printed again has quotes only where they are needed
    const item = [JSON.stringify(name), name].find((form) => text.includes(form, position));
    if (item === undefined) continue;
    const start = text.indexOf(item, position);
    parts.push(
      { text: text.slice(position, start), loc: written, reshaped: true },
      { text: item, loc: writtenLoc(value), reshaped: true }
    );
    position = start + item.length;
  }
  return [...parts, { text: text.slice(position), loc: written, reshaped: true }];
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
  if (key === 'allowed-tools') return listParts(text.slice(start, end), from?.value, original.loc);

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
  const isCopy = node && frontmatterValue(valueNodeToValue(node)) === text;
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
  if (node?.type !== 'ObjectValueNode') return undefined;
  return [...node.fields].reverse().find((field) => field.name === name);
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

/**
 * The fields of a .prs contract as plain data, or undefined when the value is
 * not a contract. Then the SKILL.md one stays in the frontmatter.
 */
function contractFields(contract: unknown): Record<string, Record<string, unknown>> | undefined {
  if (!isRecord(contract) || isValueNode(contract)) return undefined;
  const fields = createSafeRecord<Record<string, unknown>>();
  for (const [name, field] of Object.entries(contract)) {
    if (!isRecord(field) || isValueNode(field)) return undefined;
    fields[name] = frontmatterField(field as Record<string, Value>);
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

/** A skill filled from its file, with what the canonical tree needs. */
interface PlacedSkill extends LoadedSkill {
  rawFrontmatter: PlacedUpdate | undefined;
}

/** What is known when the skill file of one skill is read. */
interface SkillFillOptions {
  skillName: string;
  /** The file which is resolved. */
  sourceFile: string;
  /** Where to write an `@extend` for the skill of a composed file. */
  extendIn: string | undefined;
  /** A file which uses this one can still give a missing argument. */
  deferParams: boolean;
  /** A file which uses this one can still fill a `{{template}}`. */
  deferTemplates: boolean;
  /** Counts what parameters fill, for the whole resolution. */
  filled: FilledText | undefined;
  /** A later file can add a removed reference again, so only the entry leaves its file out. */
  isFinal: boolean;
  /** The .prs value of a key. */
  prsValue: SkillValueSource['prsValue'];
  /** The file of the `@skills` block. */
  blockFile: string;
  logger: Logger;
  /** Gets the warnings about replaced values. */
  warnings: Logger;
}

/** How the arguments of a skill fill the texts of one of its files. */
interface FileFill {
  readonly args: Record<string, Value>;
  readonly fillPart: PartFill;
  /**
   * The body can show a `{{name}}` of another template language, so a SKILL.md takes only the
   * parameters which it declares.
   */
  readonly fillBody: (path: string) => PartFill;
  /**
   * A file which uses this one can still give a missing value, so keep only the
   * place of the body. The final file reads the skill file again.
   */
  readonly waits: boolean;
}

function fillOfFile(
  skill: Record<string, Value>,
  { params }: ParsedSkillMd,
  { skillName, extendIn, deferParams, deferTemplates, filled, prsValue }: SkillFillOptions
): FileFill {
  const args = extractSkillArgs(skill);
  const how = { skill: skillName, deferred: deferTemplates, composedIn: extendIn, filled };
  const waits = deferParams && lacksArgument(params, args);
  const asWritten: PartFill = (part) => part;
  const { fillPart, fillOwn } = waits
    ? { fillPart: asWritten, fillOwn: asWritten }
    : skillPartFill(skill, params, args, how, argumentPlace(prsValue));
  const fillBody = (path: string): PartFill => (basename(path) === 'SKILL.md' ? fillOwn : fillPart);
  return { args, fillPart, fillBody, waits };
}

/** What is known about a skill of the file when its skill file is read. */
function fillOptionsOf(
  skillName: string,
  { options, picked, skillsBlock, valueNode, sourceFile, logger, warnings }: NativeSkillPass
): SkillFillOptions {
  const composed = skillName === picked;
  return {
    skillName,
    sourceFile,
    extendIn: composed ? composedPlace(skillsBlock) : undefined,
    deferParams: options.deferParams === true && !composed,
    deferTemplates: options.deferTemplates === true,
    filled: options.filled,
    isFinal: options.deferParams !== true,
    prsValue: (key) => valueNode(skillName, key),
    blockFile: skillsBlock?.loc.file ?? sourceFile,
    logger,
    warnings,
  };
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
  const raw = await readSourceText(file.path);
  const source = { path: file.path, raw, parsed: parseSkillMd(raw, file.path, alreadyWarned) };
  return fillFromFile(skill, source, options, { takesBody: file.hasBody });
}

/** The canonical value of a skill in the skills block. */
export function skillNode(block: Block | undefined, name: string): ValueNode | undefined {
  const entries = block?.canonicalBody?.entries ?? [];
  const entry = [...entries]
    .reverse()
    .find((candidate) => candidate.type === 'FieldEntry' && candidate.name === name);
  return entry?.type === 'FieldEntry' ? entry.value : undefined;
}

/** The value of a field of an object, the last one when it is written again. */
export function fieldValue(node: ValueNode | undefined, name: string): ValueNode | undefined {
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
  /** The fields which the skill did not have before, so they have no place yet. */
  added?: readonly string[];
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

/** Whether a value, when there is one, is written in the given file and not merged from others. */
function isWrittenOnlyIn(node: ValueNode | undefined, file: string): boolean {
  return node === undefined || (node.loc.file === file && !isWrittenOutside(node, file));
}

/** The paths of a list which `.prs` files write. The ones of another skill file are left out. */
function prsPaths(node: ValueNode | undefined): string[] {
  const elements = node?.type === 'ArrayValueNode' ? node.elements : [];
  return elements
    .filter(({ value }) => !writtenLoc(value).file.endsWith('.md'))
    .map(({ value }) => textOf(valueNodeToValue(value)));
}

/**
 * The `references` and `scripts` of a skill file for the skill, with the ones of `.prs` files and
 * the paths which other layers added after them. `reads` tells whether the skill takes a list from
 * the file.
 */
function nativeLists(
  { references, scripts }: ParsedSkillMd,
  file: string,
  skill: Record<string, Value>,
  { blockFile, prsValue }: Pick<SkillFillOptions, 'blockFile' | 'prsValue'>,
  reads: (key: string) => boolean
): Record<string, Value> {
  const paths = prsPaths(prsValue('references'));
  const withReferences = (native: readonly string[]): Record<string, Value> =>
    reads('references')
      ? withAddedReferences(native, file, skill, { paths, blockFile })
      : withNativeSources(native, file, skill);
  return {
    ...(references && withReferences(references)),
    ...(scripts &&
      reads('scripts') && {
        scripts: [...new Set([...scripts, ...prsPaths(prsValue('scripts'))])],
      }),
  };
}

/**
 * The `references` of a SKILL.md which the skill still has, with the place of each. `leaving` has
 * the paths of the files which nothing lists any more.
 */
function keptReferences(
  { references = [], scripts = [] }: ParsedSkillMd,
  file: string,
  skill: Record<string, Value>,
  locations: readonly SourceLocation[] = []
): { paths: string[]; locations: SourceLocation[]; leaving: Set<string>; isChanged: boolean } {
  const current = new Set(textList(skill['references']).map(normalizePath));
  const run = new Set([...scripts, ...textList(skill['scripts'])].map(normalizePath));
  const isKept = references.map((path) => current.has(normalizePath(path)));
  const removed = references.filter((_, index) => !isKept[index]).map(normalizePath);
  const leaving = removed.filter((path) => !run.has(path));
  return {
    paths: references.filter((_, index) => isKept[index]),
    locations: locations.filter((_, index) => isKept[index]),
    leaving: new Set(leaving.map((path) => resolve(dirname(file), path))),
    isChanged: removed.length > 0,
  };
}

/** Take the resources out of the skill which come from one of the files. */
function removeResources(skill: Record<string, Value>, files?: ReadonlySet<string>): void {
  const resources = skill['resources'];
  if (!files?.size || !Array.isArray(resources)) return;
  skill['resources'] = resources.filter(
    (resource) => !isRecord(resource) || !files.has(resource['origin'] as string)
  );
}

/** Whether no .prs file wrote or changed a value of the skill. */
function isOpenValue(skill: Record<string, Value>, key: string): boolean {
  return !Object.hasOwn(skill, key) || isFileValue(skill, key);
}

/**
 * The lists of the SKILL.md at `file`. The ones of a skill which was read from this file before
 * hold the changes of the layers above it, so they stay.
 */
function listsOfSkillFile(
  parsed: ParsedSkillMd,
  file: string,
  skill: Record<string, Value>,
  options: SkillFillOptions,
  { localPath, folders }: NativeSkillPass
): Record<string, Value> {
  const readBefore = nativeSkillFile(skill) === file || hasListsOf(skill, file);
  const reads = (key: string): boolean => !readBefore || isOpenValue(skill, key);
  const lists = nativeLists(parsed, file, skill, options, reads);
  const isOwn = isInLocalSkills(file, localPath, folders.universalDir);
  const own = isOwn
    ? withOwnReferences(parsed.references ?? [], file, { ...skill, ...lists }, options.sourceFile)
    : {};
  return { ...lists, ...own, ...recordListsFile(file) };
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
  const isOpen = (key: string): boolean => isOpenValue(skill, key);
  const description = textField(skill['description']) ?? skill['description'];
  if (parsed.description && !waits && (!description || isOpen('description'))) {
    filled['description'] = fill(parsed.description);
  }
  if (parsed.params !== undefined && isOpen('params')) {
    filled['params'] = parsed.params as unknown as Value;
  }
  for (const key of FILLED_KEYS) {
    if (parsed[key] !== undefined && isOpen(key)) filled[key] = fillTexts(parsed[key], fill);
  }
  if (parsed.license !== undefined && (!skill['license'] || isOpen('license'))) {
    filled['license'] = fill(parsed.license);
  }
  // The list of a replaced file stays when this one has none, so the skill does not get more targets
  if (parsed.onlyFor !== undefined && isOpen('onlyFor')) filled['onlyFor'] = parsed.onlyFor;
}

interface SkillFileUse {
  /** False when a .prs file replaced the body. */
  takesBody?: boolean;
  /** The file with the body, when it is not the one with the frontmatter. */
  bodyFile?: SkillFile;
  /** The fields which the file adds to a value of the project, by the key of the value. */
  added?: ReadonlyMap<string, readonly string[]>;
  /** The `references` and `scripts`, when they are not the ones of the file with the frontmatter. */
  lists?: Record<string, Value>;
  /** The bodies of the skill file which this one replaces. */
  replacedBodies?: readonly string[];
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

/** The `allowed-tools` of a skill with phases, when they are not the ones of its file. */
function changedTools(
  { allowedTools, __composedFrom: phases }: Record<string, Value>,
  native: readonly string[],
  isJoined: boolean
): Record<string, readonly string[]> {
  const tools = Array.isArray(phases) || isJoined ? skillTools(allowedTools) : undefined;
  if (tools === undefined) return {};
  return JSON.stringify(tools) === JSON.stringify(native) ? {} : { 'allowed-tools': tools };
}

/** Put what an `@extend` appended after the body of the file. */
function addAppendedText(
  filled: Record<string, Value>,
  skill: Record<string, Value>,
  { written, replacedBodies }: { written: string; replacedBodies: readonly string[] },
  { skillName, sourceFile, isFinal }: SkillFillOptions
): void {
  const texts = { body: filled['content'] as TextContent, written };
  const replaced = { file: nativeSkillFile(skill), bodies: replacedBodies };
  Object.assign(filled, withFileBody(texts, skill, replaced, sourceFile));
  // The composition counted the phases without the body of the file. A file which uses this one
  // can replace the text, and a phase is counted again in the skill which it goes into.
  if (isFinal && Array.isArray(skill['__composedFrom'])) {
    checkComposedContentSize(textField(filled['content'])!, skillName, sourceFile);
  }
}

/** A skill with the body and the frontmatter of its file, filled with its arguments. */
function fillFromFile(
  skill: Record<string, Value>,
  { path, raw, parsed }: SkillFile,
  options: SkillFillOptions,
  {
    takesBody = true,
    bodyFile = { path, raw, parsed },
    added = new Map(),
    lists,
    replacedBodies = [],
  }: SkillFileUse = {}
): LoadedSkill {
  const filled: Record<string, Value> = { ...skill };
  const { skillName, extendIn, prsValue, sourceFile, isFinal, warnings } = options;
  const { args, fillPart, fillBody, waits } = fillOfFile(skill, parsed, options);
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
      fillBody(bodyFile.path),
      waits
    );
  fillFrontmatterValues(filled, skill, parsed, fill, waits);
  const nativeTools = textList(fillTexts(parsed.allowedTools ?? [], fill));
  const joinedTools = toolsWithFile(parsed.allowedTools && nativeTools, skill);
  if (joinedTools) filled['allowedTools'] = joinedTools;
  Object.assign(
    filled,
    lists ?? nativeLists(parsed, path, skill, options, (key) => isOpenValue(skill, key))
  );
  const parts = fileParts(
    skill,
    FILLED_KEYS.filter((key) => isMixed(skill, key)),
    { path, parsed },
    fillPart
  );
  for (const [key, part] of [...parts].filter(([name]) => added.has(name))) {
    parts.set(key, { ...part, added: added.get(key) });
  }
  for (const [key, part] of parts) filled[key] = refillParts(skill[key]!, part);
  const kept = isFinal ? keptReferences(parsed, path, filled) : undefined;
  removeResources(filled, kept?.leaving);
  // The raw frontmatter starts on the line after the opening delimiter
  let rawFrontmatter: FrontmatterUpdate | undefined;
  if (parsed.rawFrontmatter !== undefined) {
    const start = { file: path, line: place.line + 1, column: 1 };
    const original = fillFrontmatter({ text: parsed.rawFrontmatter, loc: start }, fillPart);
    rawFrontmatter = rawFrontmatterWithPrsValues(
      parsed,
      original,
      skill,
      {
        skillName,
        skillMdPath: path,
        sourceFile,
        prsValue,
        changedLists: {
          ...(kept?.isChanged && { references: kept.paths }),
          ...changedTools(filled, nativeTools, joinedTools !== undefined),
        },
        ownTools: Array.isArray(skill['__composedFrom']) ? toolsWithoutPhases(skill) : undefined,
      },
      warnings
    );
    filled['__rawFrontmatter'] = rawFrontmatter.text;
  }
  recordFileValues(filled, path, skill, parts);
  // The tools of the phases are not from the file
  if (joinedTools) {
    (filled[FILE_VALUES_KEY] as Record<string, Value>)['allowedTools'] = nativeTools;
  }
  if (body) addAppendedText(filled, skill, { written: body, replacedBodies }, options);
  const locations = frontmatterValueLocations(skill, filled, written, path);
  for (const [key, part] of parts) locations.set(key, { ...part.loc, part });
  const strings = filledStrings(written?.strings ?? new Map(), fillPart);
  return { skill: filled, locations, rawFrontmatter, strings };
}

/** Include formatter-specific fields that only occur in the raw YAML, in file order. */
function replacedFrontmatter(
  skill: Record<string, Value>,
  raw: Value | undefined,
  by: string
): Map<string, LostNames> {
  const dropped = new Map<string, LostNames>();
  const file = fileOfValue(skill, '__rawFrontmatter');
  if (file !== undefined && file !== by) {
    for (const [key, value] of Object.entries(frontmatterValues(raw))) {
      if (FIXED_FIELDS.has(key) || value === null || value === undefined) continue;
      const field = { file, by, key };
      dropped.set(
        key,
        NAMED_YAML_KEYS.has(key) ? { ...field, names: [...entryNames(key, value)] } : field
      );
    }
  }
  return dropped;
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
): {
  declared: Record<string, Value>;
  dropped: LostNames[];
  added: Map<string, readonly string[]>;
} {
  const declared = { ...skill };
  const added = new Map<string, readonly string[]>();
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  if (!known || parsed.rawFrontmatter === undefined) return { declared, dropped: [], added };

  const dropped = replacedFrontmatter(skill, known['__rawFrontmatter'], path);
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
      const names = Object.keys(own).filter((name) => !Object.hasOwn(value, name));
      declared[key] = { ...own, ...value };
      // A field of the project is not from the file, also when both have the same text
      values[key] = Object.fromEntries(names.map((name) => [name, own[name] as Value]));
      added.set(key, names);
      files[key] = path;
    }
    // Keep the source and individual names of parsed fields, including mixed .prs values.
    if (key === 'params') continue;
    const yamlKey = frontmatterKey(key);
    const field = { file, by: path, key: yamlKey };
    dropped.set(
      yamlKey,
      NAMED_YAML_KEYS.has(yamlKey)
        ? { ...field, names: [...entryNames(yamlKey, known[key])] }
        : field
    );
  }
  declared[FILE_VALUES_KEY] = { ...values, [OTHER_FILES_KEY]: files };
  return { declared, dropped: [...dropped.values()], added };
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

/** Frontmatter YAML keys whose dropped entries are reported by item or field name. */
const NAMED_YAML_KEYS: ReadonlySet<string> = new Set([
  'inputs',
  'outputs',
  'allowed-tools',
  'metadata',
]);

/**
 * The entry of the other files with the names which an imported file lost. A file which uses it can
 * still write one of them, so the entry file warns.
 */
const LOST_NAMES_KEY = '__lostNames';

/** A missing YAML field or its missing entries. An absent key denotes the skill body. */
interface LostNames {
  readonly file: string;
  readonly by: string;
  readonly key?: string;
  readonly names?: readonly string[];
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

/** The field names of a contract or metadata mapping, or the items of an allowed-tools value. */
function entryNames(yamlKey: string, value: unknown): ReadonlySet<string> {
  if (yamlKey === 'allowed-tools') return new Set(skillTools(value as Value | undefined) ?? []);
  return valueNames(value);
}

/** Compare with the final skill, since a later .prs file can restore a field or some of its entries. */
function missingField(
  key: string,
  names: readonly string[] | undefined,
  skill: Record<string, Value>,
  raw: Record<string, unknown>
): string | undefined {
  const property = skillKeyOf(key);
  const local = Object.hasOwn(raw, key) ? raw[key] : undefined;
  if (!names) {
    if (local !== undefined && local !== null) return undefined;
    const value = Object.hasOwn(skill, property) ? skill[property] : undefined;
    if (value !== undefined && value !== null) return undefined;
    return key;
  }
  const present = entryNames(key, skill[property]);
  const written = entryNames(key, local);
  // A tool which a .prs file removed is not one to add again
  const removed = key === 'allowed-tools' ? new Set(removedNames(skill)) : undefined;
  const missing = names.filter(
    (name) => !present.has(name) && !written.has(name) && !removed?.has(name)
  );
  return missing.length > 0 ? `${key} (${missing.join(', ')})` : undefined;
}

/** Warn about each frontmatter field of an import which the result does not have. */
function warnLostNames(
  lost: readonly LostNames[],
  skill: Record<string, Value>,
  { skillName, logger }: SkillFillOptions
): void {
  if (lost.length === 0) return;
  const rawPresent = frontmatterValues(skill['__rawFrontmatter']);
  const messages = new Map<string, { by: string; file: string; values: string[] }>();
  for (const { file, by, key, names } of lost) {
    if (key === undefined) {
      if (hasReplacedContent(skill)) continue;
      logger.warn(`Skill '${skillName}': content in ${file} differs from ${by}. Using ${by}.`);
      continue;
    }
    const entry = missingField(key, names, skill, rawPresent);
    if (entry === undefined) continue;
    const id = JSON.stringify([by, file]);
    const message = messages.get(id) ?? { by, file, values: [] };
    message.values.push(entry);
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
function valueNames(value: unknown): ReadonlySet<string> {
  if (Array.isArray(value)) return new Set(textList(value));
  return new Set(isRecord(value) ? Object.keys(value) : []);
}

/** The file which an imported skill has its frontmatter from, when the local file has none. */
async function frontmatterSource(
  skill: Record<string, Value>,
  { path, parsed }: SkillFile
): Promise<SkillFile | undefined> {
  const file = parsed.rawFrontmatter === undefined ? recordedFile(skill)?.path : undefined;
  if (file === undefined || file === path || !(await fileExists(file))) return undefined;
  const raw = await readSourceText(file);
  return { path: file, raw, parsed: parseSkillMd(raw, file, alreadyWarned) };
}

type SkillValues = Record<string, Value>;

/** Whether a SKILL.md has another body than the sealed content of a skill. */
function isOtherBody(
  skill: SkillValues,
  seals: readonly SkillSeal[],
  body: string,
  file: string
): boolean {
  if (skill['content'] === undefined || nativeSkillFile(skill) === file) return false;
  if (!seals.some(({ sealed }) => sealedProperties(sealed).has('content'))) return false;
  return !isSameText(skill['content'], body);
}

/** The properties of a skill which can be sealed, those only its raw frontmatter has included. */
function replaceValues(skill: SkillValues, rawFrontmatter?: unknown): SkillValues {
  const frontmatter = frontmatterValues(rawFrontmatter);
  const values = SKILL_REPLACE_PROPERTY_NAMES.map((name) => [
    name,
    skill[name] ?? (name === 'content' ? undefined : frontmatter[frontmatterKey(name)]),
  ]);
  return Object.fromEntries(values.filter(([, value]) => value !== undefined)) as SkillValues;
}

const FILE_FLAGS = ['userInvocable', 'disableModelInvocation'] as const;

/**
 * The skills with the two flags which only the frontmatter of their SKILL.md has, for a
 * comparison of a skill before and after a merge.
 */
export function withFileFlags(blocks: readonly Block[]): Block[] {
  return blocks.map((block) => {
    const { content } = block;
    if (block.name !== 'skills' || !('properties' in content)) return block;
    const properties = Object.entries(content.properties).map(([name, skill]) => {
      if (!isPlainObject(skill)) return [name, skill];
      const all = replaceValues(skill, skill['__rawFrontmatter']);
      const flags = FILE_FLAGS.filter((flag) => all[flag] !== undefined);
      return [name, { ...skill, ...Object.fromEntries(flags.map((flag) => [flag, all[flag]])) }];
    });
    return {
      ...block,
      content: { ...content, properties: Object.fromEntries(properties) as Record<string, Value> },
    };
  });
}

/**
 * The properties which the frontmatter of the `SKILL.md` of a skill has a value for. Only the
 * ones which a `.prs` file writes there too: `examples` or `requires` do more in a `.prs` file.
 */
export function fileFieldValues(skill: SkillValues): SkillValues {
  const written = frontmatterValues(skill['__rawFrontmatter']) as SkillValues;
  const fields = [...PRS_FIELDS].filter(([, key]) => isOtherValue(key, undefined, written[key]));
  return Object.fromEntries(fields.map(([property, key]) => [property, written[key]!]));
}

function frontmatterKey(property: string): string {
  return property.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** The values of a skill which are not from the given SKILL.md. */
function valuesOutside(
  skill: SkillValues,
  file: string,
  nodeOf: (key: string) => ValueNode | undefined
): SkillValues {
  const values = Object.entries(replaceValues(skill)).filter(
    ([key]) => key !== 'content' && nodeOf(key)?.loc.file !== file
  );
  return Object.fromEntries(values);
}

const NEUTRAL_VALUES: readonly [string, (value: Value) => boolean][] = [
  ['trigger', () => true],
  ['license', () => true],
  ['userInvocable', (value) => value === true],
  ['disableModelInvocation', (value) => value === false],
  // A file without its own list keeps the one of the skill
  ['onlyFor', () => true],
];

/** The tools of a text like `Read, Bash(git log)`. A space inside brackets does not end a name. */
function splitTools(text: string): string[] {
  const names = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth <= 0 && /[\s,]/.test(char)) names.push('');
    else names[names.length - 1] += char;
  }
  return names.filter(Boolean);
}

/** The names of tools, which SKILL.md can have in one text and a merge of layers can repeat. */
function toolNames(value: Value | undefined): string {
  const names = Array.isArray(value)
    ? value.map((name) => String(textField(name)).replace(/,$/, ''))
    : splitTools(textField(value) ?? '');
  return JSON.stringify([...new Set(names)].sort((a, b) => a.localeCompare(b)));
}

/**
 * The values of a skill after a SKILL.md is read. The formatters print the fields of the .prs files
 * and of the phases too, but the file has to write a sealed value itself.
 */
function printedValues({ before, updated, body, written }: SealedSkillFile): SkillValues {
  const raw = written ?? updated['__rawFrontmatter'];
  const values = raw === undefined ? { ...before } : replaceValues({}, raw);
  for (const name of ['content', 'description']) {
    if (updated[name] !== undefined) values[name] = updated[name];
  }
  // The same text is no change with its params filled, or with the line ends of Windows
  const { content } = before;
  if ([body, values['content']].some((text) => isSameText(content, text))) {
    values['content'] = content!;
  }
  for (const name of ['allowedTools', 'onlyFor']) {
    const names = before[name];
    if (names !== undefined && toolNames(names) === toolNames(values[name])) values[name] = names;
  }
  // No output has these, or the output is the same without them
  for (const [name, isNeutral] of NEUTRAL_VALUES) {
    if (values[name] === undefined && before[name] !== undefined && isNeutral(before[name])) {
      values[name] = before[name];
    }
  }
  return values;
}

/** A SKILL.md which would replace the values of a sealed skill. */
interface SealedSkillFile {
  readonly skillName: string;
  /** The values of the skill without the file */
  readonly before: SkillValues;
  /** The skill with the file */
  readonly updated: SkillValues;
  /** The body with its params open, unless the file fills them in another way */
  readonly body: string | undefined;
  readonly file: string;
  /** The frontmatter as the file writes it. The one of the skill by default. */
  readonly written?: string;
  /** The params which the sealed text has */
  readonly params?: readonly string[];
}

/**
 * The first change of a sealed property, with the files which seal it. The output prints the
 * frontmatter of the file, so a value which the file leaves out is a change too. A value which only
 * the file has is no change when it also gives the content.
 */
function sealChange(
  values: SealedSkillFile,
  seals: readonly SkillSeal[],
  shown: (file: string) => string
): ResolveError | undefined {
  const { skillName, before, file, params } = values;
  const printed = printedValues(values);
  const added =
    before['content'] === undefined
      ? Object.keys(printed).filter((property) => before[property] === undefined)
      : [];
  const taken = Object.fromEntries(added.map((property) => [property, printed[property]!]));
  const errors = (sealed: Value, sealedIn: string): ResolveError[] =>
    findSealedFileErrors(
      skillName,
      { ...before, ...taken, sealed },
      { ...printed, sealed },
      file,
      sealedIn,
      params
    );
  // Each file is asked for its own seal, so the error names only those of the property
  const text = (seal: SkillSeal): string | undefined => errors(seal.sealed, '')[0]?.message;
  const first = seals.find((seal) => text(seal) !== undefined);
  if (!first) return undefined;
  const files = seals.filter((seal) => text(seal) === text(first)).map(({ file: by }) => shown(by));
  return errors(first.sealed, [...new Set(files)].join(' and '))[0];
}

/**
 * Whether the file fills the params in its body as the replaced SKILL.md does: with the same default
 * when there is no argument, and with none left out. Only then can a param fill a sealed text.
 */
function hasParamsOf(
  replaced: ParsedSkillMd | undefined,
  parsed: ParsedSkillMd,
  args: Record<string, Value>
): boolean {
  const names = [...parsed.content.matchAll(SKILL_VARIABLE_PATTERN)].map(([, name]) => name);
  return names.every((name) => {
    const own = parsed.params?.find((param) => param.name === name);
    const known = replaced?.params?.find((param) => param.name === name);
    // Braces which neither file declares are only text
    if (!own) return !known;
    return (
      known !== undefined &&
      (args[own.name] !== undefined || known.defaultValue === own.defaultValue)
    );
  });
}

/** The params of the replaced SKILL.md which the sealed text has. */
function paramsOfSealedText(
  content: Value | undefined,
  replaced: ParsedSkillMd | undefined,
  replacedFile: string | null
): string[] {
  const isFromReplaced = isTextContent(content) && content.loc.file === replacedFile;
  const text = isFromReplaced ? replaced?.content : textField(content);
  const names = [...(text ?? '').matchAll(SKILL_VARIABLE_PATTERN)].map(([, name]) => name!);
  return [...new Set(names)].filter((name) =>
    replaced?.params?.some((param) => param.name === name)
  );
}

/**
 * Report a skill of the project whose folder has the name of a sealed skill in another case. Both
 * are one folder on a disk which does not keep upper and lower case apart.
 */
function checkNamesInOtherCase(
  skills: Record<string, Value>,
  found: ReadonlyMap<string, string>,
  owners: SkillOwners
): void {
  const plain = (name: string): string => name.normalize('NFC').toLowerCase();
  for (const [name, folder] of found) {
    const own = skills[name];
    const other = Object.keys(skills).find((key) => key !== name && plain(key) === plain(name));
    if (other === undefined || !isPlainObject(own)) continue;
    const sealed = skills[other];
    const file = resolve(folder, 'SKILL.md');
    if (!isPlainObject(sealed) || nativeSkillFile(own) !== file) continue;
    const seals = owners.sealsOfOthers(sealed, file);
    if (seals.length === 0) continue;
    const before = replaceValues(sealed, sealed['__rawFrontmatter']);
    const change = { skillName: other, before, updated: own, body: undefined, file };
    const error = sealChange(change, seals, (path) => owners.shown(path));
    if (error) throw error;
  }
}

/** A file in a skills directory reads its skills from beside it, and discovers none. */
function isInSkillsDirectory(sourceFile: string): boolean {
  const sourceDir = dirname(sourceFile);
  return sourceDir.includes('@skills') || basename(sourceDir) === 'skills';
}

/** The skills an extension can target, including copies that can supply a missing body. */
export async function findSkillExtensionTargets(
  sourceFile: string,
  localPath: string,
  options: NativeSkillOptions
): Promise<SkillExtensionTargets | undefined> {
  if (isInSkillsDirectory(sourceFile)) return undefined;

  const { found, copies } = await findSkillFolders(localPath, options);
  return { found, copies, canWriteFoundBodies: options.discoverUndeclared !== false };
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
    return await readSourceText(skillMdPath);
  } catch (error) {
    if (error instanceof EditorLimitError) throw error;
    logger.verbose(`Failed to read skill file: ${skillMdPath}`);
    return undefined;
  }
}

function skillLoadError(error: unknown, skillName: string, skillMdPath: string): ResolveError {
  if (error instanceof ResolveError) return error;
  const reason = error instanceof Error ? error.message : String(error);
  return wrapResolveError(error, `Failed to load skill '${skillName}': ${reason}`, {
    file: skillMdPath,
    line: 1,
    column: 1,
  });
}

/** The SKILL.md files which a project has for its skills. */
interface SkillFolders {
  /**
   * The first folder of each skill, in the order in which they are found, without the copies
   * which go with their source
   */
  readonly found: Map<string, string>;
  /** The folder of each skill with a source */
  readonly sources: Map<string, string>;
  /** The generated copy of each skill which has no other SKILL.md in the project */
  readonly copies: Map<string, string>;
  readonly universalDir: string | null;
}

export interface SkillExtensionTargets extends Pick<SkillFolders, 'found' | 'copies'> {
  /** A fragment only introduces a disk skill when it leaves the body to SKILL.md. */
  readonly canWriteFoundBodies: boolean;
}

/** What {@link resolveNativeSkills} knows about the file while it reads the skills. */
interface NativeSkillPass {
  readonly registryPath: string;
  readonly sourceFile: string;
  readonly localPath: string | undefined;
  readonly options: NativeSkillOptions;
  readonly logger: Logger;
  /** Gets the warnings about replaced values, unless a later file gives them */
  readonly warnings: Logger;
  /** The file is in a skills directory, so its skills are beside it */
  readonly isSkillsDir: boolean;
  /** A file of someone else, whose skills the project still merges with its own SKILL.md files */
  readonly isLibraryStep: boolean;
  /** The skill which a composed file gives away. Nothing reads that file again. */
  readonly picked: string | undefined;
  readonly skillsBlock: Block | undefined;
  readonly skillNodes: ReadonlyMap<string, ValueNode>;
  readonly valueNode: (skill: string, key: string) => ValueNode | undefined;
  readonly folders: SkillFolders;
  readonly sharedResources: readonly SkillResource[];
}

/** A SKILL.md, and why it is the one of a skill. */
interface SkillFilePlace {
  readonly path: string;
  readonly isRegistry: boolean;
  readonly isProjectFile: boolean;
}

/** Find the skill folders of a project, those in the local directory first. */
async function findSkillFolders(
  localPath: string | undefined,
  options: NativeSkillOptions
): Promise<SkillFolders> {
  const found = new Map<string, string>();
  const sources = new Map<string, string>();
  const copies = new Map<string, string>();
  if (!localPath) return { found, sources, copies, universalDir: null };

  const universalDir = options.universalDir
    ? await resolveUniversalDiscoveryDir(localPath, options, 'skills')
    : null;
  for (const dir of [resolve(localPath, 'skills'), ...(universalDir ? [universalDir] : [])]) {
    for (const [skillName, skillDir] of await discoverSkillDirs(dir, options)) {
      if (found.has(skillName)) continue;
      found.set(skillName, skillDir);
      const skillMd = resolve(skillDir, 'SKILL.md');
      if (dir === universalDir && (await isCopy(skillMd, options.isCopyOfSource, options))) {
        copies.set(skillName, skillMd);
      } else {
        sources.set(skillName, skillDir);
      }
    }
  }
  await leaveOutUneditedCopies(found, copies, options);
  return { found, sources, copies, universalDir };
}

/** Take the copies which go with their source out of the found folders. */
async function leaveOutUneditedCopies(
  found: Map<string, string>,
  copies: ReadonlyMap<string, string>,
  options: NativeSkillOptions
): Promise<void> {
  for (const [skillName, skillMd] of copies) {
    if (await isCopy(skillMd, options.isUneditedCopy, options)) found.delete(skillName);
  }
}

/** Add each skill of the folders which the file does not declare. Tells whether there is one. */
function addUndeclaredSkills(
  skills: Record<string, Value>,
  { found }: SkillFolders,
  options: NativeSkillOptions,
  logger: Logger
): boolean {
  if (options.discoverUndeclared === false) return false;
  const added = [...found].filter(([skillName]) => !Object.hasOwn(skills, skillName));
  for (const [skillName, skillDir] of added) {
    logger.verbose(`Auto-discovered skill: ${skillName} (from ${skillDir})`);
    skills[skillName] = {};
  }
  return added.length > 0;
}

/** The folders of a project to which a link beside a skill may lead. */
function knownRoots(registryPath: string, projectRoot: string | undefined): string[] {
  return projectRoot === undefined ? [registryPath] : [registryPath, projectRoot];
}

/** The resources of the `shared` directory, which each skill of the project gets. */
async function findSharedResources(
  localPath: string | undefined,
  registryPath: string,
  projectRoot: string | undefined,
  logger: Logger
): Promise<SkillResource[]> {
  if (!localPath) return [];
  const sharedDir = resolve(localPath, 'shared');
  assertProjectRead(sharedDir, projectRoot, registryPath);
  if (!(await fileExists(sharedDir))) return [];
  try {
    const resources = await discoverSkillResources(
      sharedDir,
      logger,
      [],
      knownRoots(registryPath, projectRoot)
    );
    if (resources.length > 0) {
      logger.verbose(`Discovered ${resources.length} shared resources from ${sharedDir}`);
    }
    return resources;
  } catch (error) {
    if (error instanceof ResolveError) throw error;
    logger.verbose(`Failed to discover shared resources from ${sharedDir}`);
    return [];
  }
}

/** The SKILL.md which the project has for a skill. */
async function projectSkillFile(
  skillName: string,
  { localPath, options, folders }: NativeSkillPass
): Promise<string | null> {
  const discoveredDir = folders.sources.get(skillName);
  if (discoveredDir) return resolve(discoveredDir, 'SKILL.md');

  const localCandidate = localPath ? resolve(localPath, 'skills', skillName, 'SKILL.md') : null;
  if (localCandidate && (await hasSkillFile(localCandidate, options))) return localCandidate;

  if (!folders.universalDir || folders.copies.has(skillName)) return null;
  const universalCandidate = resolve(folders.universalDir, skillName, 'SKILL.md');
  // A generated file is no source, so it must not hide the registry.
  const isSource =
    (await hasSkillFile(universalCandidate, options)) &&
    !(await isGeneratedOutput(universalCandidate, options));
  return isSource ? universalCandidate : null;
}

/**
 * Whether a sealed content which an imported file of the project has stays, so a merge compares no
 * value of the SKILL.md with it. A skill without one takes it from the SKILL.md.
 */
function keepsSealedContent(
  skillName: string,
  skill: Record<string, Value>,
  { options, picked }: NativeSkillPass
): boolean {
  return (
    options.isReadAgain === true &&
    skill['sealed'] !== undefined &&
    skill['content'] !== undefined &&
    skillName !== picked
  );
}

/**
 * Whether a skill of the project needs no file before the project reads its own. Only a seal needs
 * what the library has, and the registry gives nothing to a skill of the project.
 */
function waitsForProjectFile(
  skill: Record<string, Value>,
  { isLibraryStep }: NativeSkillPass
): boolean {
  return skill['sealed'] === undefined || (!isLibraryStep && nativeSkillFile(skill) === null);
}

/** The fallback SKILL.md when there is no project file to read at this step. */
async function fallbackSkillFile(
  skillName: string,
  skill: Record<string, Value>,
  registryCandidate: string,
  pass: NativeSkillPass
): Promise<string | undefined> {
  // A skill already read from a SKILL.md (for example by an inherited
  // project) is read again from that file, so this project's arguments
  // and shared files apply. The registry does not outrank it.
  const native = nativeSkillFile(skill);
  // Nor does it outrank another file which the project imports.
  const imported = recordedFile(skill);
  if (!native && imported && imported.path !== registryCandidate) return undefined;
  const other = native ?? registryCandidate;
  // The copy is the last source left, unless the file writes the skill itself.
  const copy = isUnwritten(skill) ? pass.folders.copies.get(skillName) : undefined;
  return copy && !(await hasSkillFileOf(other, pass)) ? copy : other;
}

/** The SKILL.md to read for a skill, which may not exist. */
async function placeOfSkillFile(
  skillName: string,
  skill: Record<string, Value>,
  pass: NativeSkillPass
): Promise<SkillFilePlace | undefined> {
  // Resolve only the disk skills which survive the import filters and metadata merges.
  if (
    pass.options.isReadAgain === true &&
    skill[IMPLICIT_SKILL_REFERENCE] === true &&
    skillName !== pass.picked &&
    skill['sealed'] === undefined &&
    isUnwritten(skill)
  ) {
    return undefined;
  }
  const registryCandidate = resolve(pass.registryPath, '@skills', skillName, 'SKILL.md');
  const place = (path: string, isProjectFile: boolean): SkillFilePlace => {
    const isRegistry = path === registryCandidate;
    return { path, isRegistry, isProjectFile: isProjectFile && !isRegistry };
  };
  const keepsContent = keepsSealedContent(skillName, skill, pass);
  if (pass.isSkillsDir) {
    const beside = resolve(dirname(pass.sourceFile), skillName, 'SKILL.md');
    // A file in the skills folder of the project has a SKILL.md of the project beside it
    if (keepsContent && beside === (await projectSkillFile(skillName, pass))) return undefined;
    return place(beside, false);
  }

  const projectFile = await projectSkillFile(skillName, pass);
  if (projectFile) {
    const isReadLater = (pass.isLibraryStep && skillName !== pass.picked) || keepsContent;
    if (!isReadLater) return place(projectFile, true);
    if (waitsForProjectFile(skill, pass)) return undefined;
  }

  const fallback = await fallbackSkillFile(skillName, skill, registryCandidate, pass);
  return fallback === undefined ? undefined : place(fallback, false);
}

/** A SKILL.md which was read for a skill. */
interface ReadSkillFile {
  readonly place: SkillFilePlace;
  readonly rawContent: string;
  readonly parsed: ParsedSkillMd;
}

/**
 * The seals which hold for a SKILL.md. The project can change what it seals itself. Without owners
 * nobody can be told apart, so only the file in a skills folder which seals and writes the content
 * can change it.
 */
function sealsAgainst(
  skillName: string,
  { path, isRegistry }: SkillFilePlace,
  skill: Record<string, Value>,
  { options, isSkillsDir, valueNode, sourceFile }: NativeSkillPass
): SkillSeal[] {
  const { owners } = options;
  if (!owners) {
    const sealed = skill['sealed'];
    const isItsOwn =
      isSkillsDir &&
      ['sealed', 'content'].every((key) => isWrittenOnlyIn(valueNode(skillName, key), sourceFile));
    return sealed === undefined || isItsOwn ? [] : [{ file: '', sealed }];
  }
  // The registry is only a fallback, so it does not change its own seals either
  return isRegistry ? owners.foreignSeals(skill) : owners.sealsOfOthers(skill, path);
}

/** The error for a SKILL.md which changes what someone else seals. */
async function sealErrorOf(
  skillName: string,
  skill: Record<string, Value>,
  updated: Record<string, Value>,
  { place, rawContent, parsed }: ReadSkillFile,
  pass: NativeSkillPass
): Promise<ResolveError | undefined> {
  const { owners } = pass.options;
  const seals = sealsAgainst(skillName, place, skill, pass);
  if (seals.length === 0) return undefined;

  const source = nativeSkillFile(skill);
  const isSameFile = source === place.path;
  // A file of an import is read as it is
  if (isSameFile && !place.isProjectFile) return undefined;
  const replacedFile = isSameFile ? replacedSkillFile(skill, place.path) : source;
  const sourceText =
    replacedFile === null ? undefined : await readSkillFile(replacedFile, pass.logger);
  if (!isSameFile && isSameText(sourceText, rawContent)) return undefined;

  const ownSkill = skillToCompare(skill, pass);
  const before = isSameFile
    ? valuesOutside(ownSkill, place.path, (key) => pass.valueNode(skillName, key))
    : replaceValues(ownSkill, skill['__rawFrontmatter']);
  const replaced =
    sourceText === undefined ? undefined : parseSkillMd(sourceText, replacedFile!, alreadyWarned);
  const isFill = hasParamsOf(replaced, parsed, extractSkillArgs(skill));
  // The same body with other arguments is no other text
  const isSameBody = isSameText(replaced?.content, parsed.content);
  const body = isSameBody ? textField(before['content']) : parsed.content;
  const params = paramsOfSealedText(before['content'], replaced, replacedFile);
  const written = parsed.rawFrontmatter;
  const change = { skillName, before, updated, file: place.path, written, params };
  const errorOf = (values: SealedSkillFile): ResolveError | undefined =>
    sealChange(values, seals, (file) => owners?.shown(file) ?? file);
  // A layer below compared the text of this file, but not with these arguments
  if (isSameFile && !isFill && ownSkill['content'] !== undefined) {
    const [text, filled] = [ownSkill, updated].map(({ content }) => ({ content: content! }));
    const error = errorOf({
      ...change,
      before: text!,
      updated: filled!,
      body: undefined,
      written: undefined,
    });
    if (error) return error;
  }
  return (
    errorOf({ ...change, body: isFill ? body : undefined }) ??
    otherKeyError(skillName, seals, skill, replaced, parsed, place.path, owners)
  );
}

/**
 * A skill with `sealed: true` keeps the keys which no property can name, such as `hooks`: a
 * file which takes its place cannot add, change or remove one.
 */
function otherKeyError(
  skillName: string,
  seals: readonly SkillSeal[],
  skill: Record<string, Value>,
  replaced: ParsedSkillMd | undefined,
  parsed: ParsedSkillMd,
  path: string,
  owners: SkillOwners | undefined
): ResolveError | undefined {
  const full = seals.filter(({ sealed }) => sealed === true);
  // A file without frontmatter replaces only the body
  if (full.length === 0 || parsed.rawFrontmatter === undefined) return undefined;
  const before = frontmatterValues(replaced?.rawFrontmatter ?? skill['__rawFrontmatter']);
  const after = frontmatterValues(parsed.rawFrontmatter);
  // A field of a `.prs` file stays without the skill file having it
  const fields = otherFields(skill);
  const [key] = changedOtherKeys({ ...fields, ...before }, { ...fields, ...after });
  if (key === undefined) return undefined;
  const files = [...new Set(full.map(({ file }) => owners?.shown(file) ?? file))];
  const names = files.filter(Boolean).join(' and ');
  const by = names && ` in ${names}`;
  return new ResolveError(
    `Cannot change '${key}' on sealed skill "${skillName}" (sealed: true${by})`,
    { file: path, line: 1, column: 1 }
  );
}

/** Whether another file imports the skills and checks their seals. */
function isCheckedLater({ options, isSkillsDir }: NativeSkillPass): boolean {
  return options.deferSealErrors === true && !isSkillsDir;
}

/**
 * The skill to compare with a SKILL.md. The phases which this file adds are no change of a sealed
 * value. In an import they are a part of the skill, which a file of the project must not change.
 */
function skillToCompare(
  skill: Record<string, Value>,
  pass: NativeSkillPass
): Record<string, Value> {
  return isCheckedLater(pass) ? skill : withoutOwnPhases(skill, pass.sourceFile);
}

function readResourceValues(values: Value | undefined): SkillResource[] {
  const resources: SkillResource[] = [];
  if (!Array.isArray(values)) return resources;
  for (const value of values) {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) continue;
    const { relativePath, content, origin, executable, modeAdvisory } = value as Record<
      string,
      Value
    >;
    if (typeof relativePath !== 'string' || typeof content !== 'string') continue;
    resources.push({
      relativePath,
      content,
      ...(typeof origin === 'string' ? { origin } : {}),
      ...(typeof executable === 'boolean' ? { executable } : {}),
      ...(modeAdvisory === true ? { modeAdvisory } : {}),
    });
  }
  return resources;
}

/** The files which the frontmatter of a SKILL.md lists, or the ones which are left of them. */
async function listedResources(
  parsed: ParsedSkillMd,
  skillDir: string,
  locations: SkillFrontmatterLocations | undefined,
  logger: Logger,
  kept?: { readonly paths: string[]; readonly locations: SourceLocation[] }
): Promise<SkillResource[]> {
  const resources: SkillResource[] = [];
  const frontmatter = locations?.frontmatter;
  const { scripts } = parsed;
  const references = kept?.paths ?? parsed.references;
  if (references && references.length > 0) {
    const items = kept?.locations ?? locations?.items.get('references');
    resources.push(
      ...(await resolveSkillReferences(references, skillDir, logger, frontmatter, items))
    );
  }
  if (scripts && scripts.length > 0) {
    const items = locations?.items.get('scripts');
    resources.push(...(await resolveSkillScripts(scripts, skillDir, logger, frontmatter, items)));
  }
  return resources;
}

/** Add the files next to a SKILL.md, the files which it lists and the shared ones. */
async function addSkillResources(
  updatedSkill: Record<string, Value>,
  parsed: ParsedSkillMd,
  skillMdPath: string,
  { options, registryPath, sharedResources, logger }: NativeSkillPass
): Promise<void> {
  const roots = knownRoots(registryPath, options.registryProjectRoot);
  const locations = getSkillFrontmatterLocations(parsed);
  const kept =
    options.deferParams === true
      ? undefined
      : keptReferences(parsed, skillMdPath, updatedSkill, locations?.items.get('references'));
  const skillDir = dirname(skillMdPath);
  const resourcesByPath = new Map<string, SkillResource>();
  for (const resource of [
    ...readResourceValues(updatedSkill['resources']),
    ...(await discoverSkillResources(skillDir, logger, [skillMdPath], roots)),
    ...sharedResources.map((resource) => ({
      ...resource,
      relativePath: `@shared/${resource.relativePath}`,
    })),
    ...(await listedResources(parsed, skillDir, locations, logger, kept)),
  ]) {
    if (resource.origin !== undefined && kept?.leaving.has(resource.origin)) continue;
    resourcesByPath.set(resource.relativePath, resource);
  }
  if (resourcesByPath.size === 0) return;

  const limited = limitSkillResources([...resourcesByPath.values()], {
    ...(locations?.frontmatter ?? { file: skillMdPath, line: 1, column: 1 }),
  });
  if (limited.errors[0]) throw limited.errors[0];
  updatedSkill['resources'] = limited.resources.map((resource) => ({
    relativePath: resource.relativePath,
    content: resource.content,
    ...(resource.origin ? { origin: resource.origin } : {}),
    ...(resource.executable !== undefined ? { executable: resource.executable } : {}),
    ...(resource.modeAdvisory ? { modeAdvisory: true } : {}),
  }));
}

/**
 * The body of the SKILL.md which the skill has without the one at `path`, as it is written and with
 * the values of its params. Only the text of a skill with phases is compared with it.
 */
async function importedBodies(
  skillName: string,
  skill: Record<string, Value>,
  path: string,
  pass: NativeSkillPass
): Promise<string[]> {
  if (appendedContent(skill) === undefined) return [];
  // A library does not read the file of the registry when the project has one
  const fallback = hasOnlyAppendedContent(skill)
    ? resolve(pass.registryPath, '@skills', skillName, 'SKILL.md')
    : null;
  const source = nativeSkillFile(skill) ?? fallback;
  if (source === null || source === path) return [];
  if (!mayReadPath(source, pass.registryPath, pass.options.registryProjectRoot)) return [];
  if (!(await fileExists(source))) return [];
  const rawContent = await readSkillFile(source, pass.logger);
  if (rawContent === undefined) return [];
  try {
    const parsed = parseSkillMd(rawContent, source, alreadyWarned);
    const { fillBody, waits } = fillOfFile(skill, parsed, fillOptionsOf(skillName, pass));
    const loc = { file: source, line: 1, column: 1 };
    return [parsed.content, waits ? '' : fillBody(source)({ text: parsed.content, loc }).text];
  } catch {
    // The file is replaced, so its errors are none of this skill
    return [];
  }
}

/** The skill filled from its SKILL.md. Undefined when the file is not the source of the skill. */
async function fillFromSkillFile(
  skillName: string,
  skill: Record<string, Value>,
  place: SkillFilePlace,
  rawContent: string,
  pass: NativeSkillPass
): Promise<LoadedSkill | undefined> {
  const { options, logger } = pass;
  const { path } = place;
  if (isGeneratedSkill(path, rawContent, options.isGeneratedCopy)) {
    logger.verbose(`Ignoring generated SKILL.md for skill '${skillName}': ${path}`);
    return undefined;
  }

  options.onSkillSource?.(path, skillName, appendedContent(skill) !== undefined);
  const parsed = parseSkillMd(rawContent, path, skillFileWarnings(logger));
  const ignoreForSeal = (): undefined => {
    logger.verbose(`Ignoring SKILL.md for sealed skill '${skillName}': ${path}`);
  };
  // The registry is a fallback, so a param of its file must not stop a skill with a sealed content
  const seals = place.isRegistry ? sealsAgainst(skillName, place, skill, pass) : [];
  if (isOtherBody(skillToCompare(skill, pass), seals, parsed.content, path)) return ignoreForSeal();

  const bodyFile = { path, raw: rawContent, parsed };
  const fillOptions = fillOptionsOf(skillName, pass);
  const { declared, dropped, added } = withoutOtherFile(skill, path, parsed);
  const source = (await frontmatterSource(skill, bodyFile)) ?? bodyFile;
  const loaded = fillFromFile(declared, source, fillOptions, {
    // The content of an @extend is an overlay on the body, so it stays
    takesBody: !hasReplacedContent(skill),
    bodyFile,
    added,
    lists: listsOfSkillFile(parsed, path, skill, fillOptions, pass),
    replacedBodies: await importedBodies(skillName, skill, path, pass),
  });

  const file = { place, rawContent, parsed };
  const sealError = await sealErrorOf(skillName, skill, loaded.skill, file, pass);
  if (sealError) {
    // An import can still leave the skill out, so only the entry file reports it. The registry
    // is a fallback, and the project may not be able to change it.
    const composed = skillName === pass.picked;
    if (!place.isRegistry && (composed || !isCheckedLater(pass))) throw sealError;
    return ignoreForSeal();
  }

  loaded.skill = traceSkillFile(skill, loaded.skill, parsed, path, pass);

  const lost = [
    ...recordedLostNames(skill),
    ...ignoredPrsContent(skill, loaded.skill, parsed.content, path, fillOptions),
    ...dropped,
  ];
  reportLostNames(lost, loaded.skill, fillOptions, options);
  const defer = options.deferWarnings === true;
  const rawWritten = frontmatterValues(source.parsed.rawFrontmatter);
  const filledWritten = frontmatterValues(loaded.skill['__rawFrontmatter']);
  const isReplaced =
    source.path === path &&
    recordedFile(skill)?.path !== path &&
    source.parsed.rawFrontmatter !== undefined;
  const isSuperseded = (key: string): boolean =>
    isReplaced && isResolvedNonEmptyFlag(rawWritten[key], filledWritten[key], defer);
  const quoted = [
    ...recordedQuotedFlags(skill).filter(({ key }) => !isSuperseded(key)),
    ...(isReplaced ? await quotedClosingFlags(skill, rawWritten, filledWritten, path, defer) : []),
  ];
  reportQuotedFlags(quoted, loaded.skill, fillOptions, options);
  const files = readResourceValues(loaded.skill['resources']);
  await addSkillResources(loaded.skill, parsed, path, pass);
  loaded.skill = await traceSkillResources(skill, loaded.skill, files, path, pass);
  return loaded;
}

/** A SKILL.md of the project which changes what goes into a skill, against what it was before. */
function traceSkillFile(
  skill: Record<string, Value>,
  loaded: Record<string, Value>,
  { content: body, params = [] }: ParsedSkillMd,
  path: string,
  pass: NativeSkillPass
): Record<string, Value> {
  const { localPath, folders } = pass;
  const isLocal = (file: string | undefined): boolean =>
    isInLocalSkills(file ?? null, localPath, folders.universalDir);
  if (!isLocal(path)) return loaded;
  const changed = [
    ...(replacesContent(skill, loaded, body, isLocal) || fillsContent(skill, loaded, params)
      ? ['content']
      : []),
    ...changedFields(skill, loaded),
  ];
  return withLayerTrace(
    loaded,
    changed.map((property) => ({
      property,
      source: path,
      strategy: 'replace',
      action: 'replaced',
      bases: definitionBases(skill),
      ownText: true,
    }))
  );
}

/**
 * A SKILL.md of the project which brings another file into a skill, changes one or takes one
 * away. A new file under `@shared` belongs to every skill of the project, so it does not count.
 */
async function traceSkillResources(
  declared: Record<string, Value>,
  skill: Record<string, Value>,
  files: readonly SkillResource[],
  path: string,
  pass: NativeSkillPass
): Promise<Record<string, Value>> {
  const { localPath, folders } = pass;
  if (!isInLocalSkills(path, localPath, folders.universalDir)) return skill;
  const before = new Map(files.map((file) => [file.relativePath, file.content]));
  const after = new Map(
    readResourceValues(skill['resources']).map((file) => [file.relativePath, file.content])
  );
  // The files which a `.prs` file lists are copied later, so a same one in the folder is not new
  const listed = new Map(await listedInPrs(declared, pass));
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((name) => {
    if (!before.has(name) && name.startsWith('@shared/')) return false;
    return !isSameText(before.get(name) ?? listed.get(name), after.get(name));
  });
  const properties = changed.map((name) =>
    name.startsWith('scripts/') ? 'scripts' : 'references'
  );
  return withLayerTrace(
    skill,
    [...new Set(properties)].map((property) => ({
      property,
      source: path,
      strategy: 'replace',
      action: 'replaced',
      bases: definitionBases(skill),
      ownText: true,
    }))
  );
}

/** The files which the `references` of a skill name, before they are copied to the output. */
async function listedInPrs(
  skill: Record<string, Value>,
  { registryPath, options }: NativeSkillPass
): Promise<[string, string][]> {
  const listed: [string, string][] = [];
  for (const [reference, sources] of skillReferenceFiles(skill, '')) {
    const name = normalizeSafeRelativePath(reference);
    for (const source of sources.filter((file) => isAbsolute(file))) {
      if (name === undefined) continue;
      const file = resolve(dirname(source), name);
      if (isEditorWork() && !mayReadPath(file, registryPath, options.registryProjectRoot)) continue;
      try {
        listed.push([name, await readSourceText(file, readRegularText)]);
      } catch {
        // The resolver reports a listed file which it cannot read
      }
    }
  }
  return listed;
}

/** Whether the body of the file takes the place of another content, which no `.prs` of its wrote. */
function replacesContent(
  skill: Record<string, Value>,
  loaded: Record<string, Value>,
  body: string,
  isLocal: (file: string | undefined) => boolean
): boolean {
  const content = skill['content'];
  if (!body || hasReplacedContent(skill)) return false;
  // A plain string is written in a .prs file
  const from = isTextContent(content)
    ? (content.loc[TEXT_PARTS]?.[0] ?? content).loc.file
    : undefined;
  if (isLocal(from)) return false;
  // A skill without a content gets one from the file, which is a change too
  const written = textBefore(skill);
  return !isSameText(written, body) && !isSameText(written, loaded['content']);
}

/** Whether a parameter of the file fills a place in the text which the skill had before. */
function fillsContent(
  before: Record<string, Value>,
  after: Record<string, Value>,
  params: readonly ParamDefinition[]
): boolean {
  const [was, is] = [textBefore(before), textField(after['content']) ?? ''];
  return params.some(({ name }) => was.includes(`{{${name}}}`) && !is.includes(`{{${name}}}`));
}

/** Their own comparisons see the body and the files of a skill. */
const COMPARED_APART = new Set(['content', 'references', 'scripts']);

/** The fields which say something else after the file of the skill. */
function changedFields(before: Record<string, Value>, after: Record<string, Value>): string[] {
  const [was, is] = [before, after].map((skill) => frontmatterValues(skill['__rawFrontmatter']));
  return SKILL_FIELD_NAMES.filter((field) => {
    if (COMPARED_APART.has(field)) return false;
    const key = yamlKeyOf(field);
    // The `params` of a `.prs` file are arguments, and the ones of a SKILL.md are definitions
    if (field === 'params' && before['__rawFrontmatter'] === undefined) return false;
    // The frontmatter goes into the output, so its value counts where it has one
    const value = (skill: Record<string, Value>, written: Record<string, unknown>): Value =>
      (written[key] ?? skill[field]) as Value;
    return isOtherValue(key, value(before, was!), value(after, is!));
  });
}

/** The differing content written in a `.prs` file which the body of a SKILL.md replaces. */
function ignoredPrsContent(
  skill: Record<string, Value>,
  loaded: Record<string, Value>,
  body: string,
  skillMdPath: string,
  options: SkillFillOptions
): LostNames[] {
  if (
    !body ||
    hasReplacedContent(skill) ||
    hasOnlyAppendedContent(skill) ||
    !isWrittenInPrs(skill)
  ) {
    return [];
  }
  const prsContent = textBefore(skill);
  if (prsContent.trim() === '') return [];
  if (isSameText(prsContent, body) || isSameText(prsContent, loaded['content'])) return [];

  const content = skill['content'];
  // An appended text has a file of its own, and it stays
  const contentFile = isTextContent(content)
    ? (content.loc[TEXT_PARTS]?.[0] ?? content).loc.file
    : undefined;
  const node = options.prsValue('content');
  const nodeFile = node ? writtenLoc(node).file : undefined;
  const file = [contentFile, nodeFile].find((f) => f?.endsWith('.prs')) ?? 'the .prs file';
  return [{ file, by: skillMdPath }];
}

/** Only the entry file warns, because a file which uses this one can still write a name. */
function reportLostNames(
  lost: readonly LostNames[],
  skill: Record<string, Value>,
  fillOptions: SkillFillOptions,
  { discoverUndeclared }: NativeSkillOptions
): void {
  if (discoverUndeclared === false) recordLostNames(skill, lost);
  else warnLostNames(lost, skill, fillOptions);
}

const QUOTED_FLAGS_KEY = '__quotedFlags';

/** A closing flag which an imported skill wrote as a string instead of a boolean. */
interface QuotedFlag {
  readonly key: string;
  readonly raw: string;
  readonly value: boolean;
  readonly by: string;
  /** The imported skill's parameter definitions, kept so deferred placeholders use final args. */
  readonly params?: readonly ParamDefinition[];
}

function recordedQuotedFlags(skill: Record<string, Value>): readonly QuotedFlag[] {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  const others = known?.[OTHER_FILES_KEY] as Record<string, unknown> | undefined;
  return (others?.[QUOTED_FLAGS_KEY] ?? []) as readonly QuotedFlag[];
}

function recordQuotedFlags(skill: Record<string, Value>, flags: readonly QuotedFlag[]): void {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  if (!known) return;
  const others = known[OTHER_FILES_KEY] as Record<string, Value> | undefined;
  if (flags.length === 0) return;
  const entry = { ...others, [QUOTED_FLAGS_KEY]: flags as unknown as Value };
  skill[FILE_VALUES_KEY] = { ...known, [OTHER_FILES_KEY]: entry };
}

function isResolvedNonEmptyFlag(
  rawValue: unknown,
  filledValue: unknown,
  deferWarnings: boolean
): boolean {
  if (deferWarnings && typeof rawValue === 'string' && rawValue.includes('{{')) return false;
  return (
    (filledValue ?? '') !== '' && !(typeof filledValue === 'string' && filledValue.includes('{{'))
  );
}

/** Reload the original imported frontmatter so inherited skills keep unfilled flag templates. */
async function originalImportedFrontmatter(
  skill: Record<string, Value>,
  by: string
): Promise<
  { frontmatter: Record<string, unknown>; params?: readonly ParamDefinition[] } | undefined
> {
  const importedPath = recordedFile(skill)?.path;
  if (importedPath === undefined || importedPath === by || !(await fileExists(importedPath))) {
    return undefined;
  }
  const parsed = parseSkillMd(await readSourceText(importedPath), importedPath, alreadyWarned);
  return {
    frontmatter: frontmatterValues(parsed.rawFrontmatter),
    ...(parsed.params !== undefined && { params: parsed.params }),
  };
}

function skillParamNames(
  skill: Record<string, Value>,
  frontmatter: Record<string, unknown>
): readonly string[] {
  if (Array.isArray(skill['params'])) {
    return (skill['params'] as unknown as ParamDefinition[]).map(({ name }) => name);
  }
  return isRecord(frontmatter['params']) ? Object.keys(frontmatter['params']) : [];
}

function importedParamDefinitions(skill: Record<string, Value>): readonly ParamDefinition[] {
  const known = skill[FILE_VALUES_KEY] as Record<string, Value> | undefined;
  const rawParams = Array.isArray(skill['params']) ? skill['params'] : known?.['params'];
  return Array.isArray(rawParams) ? (rawParams as unknown as ParamDefinition[]) : [];
}

/** Fill placeholders in a raw flag value using the imported skill's params, args, and bindings. */
function substitutedClosingFlag(
  raw: string,
  skill: Record<string, Value>,
  importedParams?: readonly ParamDefinition[]
): string {
  if (!raw.includes('{{')) return raw;
  const params = importedParams ?? importedParamDefinitions(skill);
  const args = extractSkillArgs(skill);
  const bound = new Map<string, Value>();
  for (const param of params) {
    const value = args[param.name] !== undefined ? args[param.name] : param.defaultValue;
    if (value !== undefined) bound.set(param.name, value);
  }
  const fromBound = boundNamesReplacer(skill);
  return raw.replaceAll(SKILL_VARIABLE_PATTERN, (match, name: string) => {
    if (name.includes('.')) return match;
    const value = bound.get(name);
    if (value === undefined) return fromBound(match, name);
    if (findNodeOfType(value, 'TemplateExpression')) return match;
    return valueToText(value);
  });
}

async function quotedClosingFlags(
  skill: Record<string, Value>,
  rawWritten: Record<string, unknown>,
  filledWritten: Record<string, unknown>,
  by: string,
  deferWarnings = false
): Promise<QuotedFlag[]> {
  const current = frontmatterValues(skill['__rawFrontmatter']);
  if (!Object.keys(KEPT_FLAGS).some((key) => typeof current[key] === 'string')) return [];
  const original = await originalImportedFrontmatter(skill, by);
  const replaced = original?.frontmatter ?? current;
  const params = original?.params ?? importedParamDefinitions(skill);
  return Object.entries(KEPT_FLAGS).flatMap(([key, value]) => {
    const raw = replaced[key];
    if (
      typeof raw !== 'string' ||
      isResolvedNonEmptyFlag(rawWritten[key], filledWritten[key], deferWarnings)
    ) {
      return [];
    }
    if (deferWarnings && raw.includes('{{')) {
      return [{ key, raw, value, by, params }];
    }
    const filled = substitutedClosingFlag(raw, skill, params);
    if (filled.trim().toLowerCase() !== String(value)) return [];
    return [{ key, raw: filled, value, by }];
  });
}

/** Only warn once all `.prs` overrides are known, matching deferred warnings of imported skills. */
function reportQuotedFlags(
  flags: readonly QuotedFlag[],
  skill: Record<string, Value>,
  { skillName, logger }: SkillFillOptions,
  { deferWarnings }: NativeSkillOptions
): void {
  if (deferWarnings === true) {
    recordQuotedFlags(skill, flags);
    return;
  }
  const frontmatter = frontmatterValues(skill['__rawFrontmatter']);
  const skillParams = skillParamNames(skill, frontmatter);
  for (const { key, raw, value, by, params } of flags) {
    const skillKey = skillKeyOf(key);
    const hasPrsOverride =
      !skillParams.includes(skillKey) && isOtherValue(key, undefined, skill[skillKey]);
    if (hasPrsOverride || (frontmatter[key] ?? '') !== '') continue;
    const filled = substitutedClosingFlag(raw, skill, params);
    if (filled.trim().toLowerCase() !== String(value)) continue;
    logger.warn(
      `Skill '${skillName}': ${key} in the imported skill is a string ` +
        `(${JSON.stringify(filled)}), not a boolean, so it was not kept. ` +
        `Write ${key}: ${value} in ${by} to keep it.`
    );
  }
}

/** A loaded skill whose values have the places which the canonical tree needs. */
function withHeldPlaces(
  loaded: LoadedSkill,
  path: string,
  { localPath, folders }: NativeSkillPass
): PlacedSkill {
  const isLocal = isInLocalSkills(path, localPath, folders.universalDir);
  return {
    ...loaded,
    locations: heldPlaces(loaded.locations, path, isLocal),
    rawFrontmatter: loaded.rawFrontmatter && placedUpdate(loaded.rawFrontmatter, path, isLocal),
  };
}

/** The SKILL.md of a skill with its text. Undefined for a skill which has no such file. */
async function findSkillFile(
  skillName: string,
  skill: Record<string, Value>,
  pass: NativeSkillPass
): Promise<{ place: SkillFilePlace; rawContent: string } | undefined> {
  const place = await placeOfSkillFile(skillName, skill, pass);
  if (!place || !(await hasSkillFileOf(place.path, pass))) return undefined;
  if (!mayReadPath(place.path, pass.registryPath, pass.options.registryProjectRoot)) {
    assertProjectRead(place.path, pass.options.registryProjectRoot, pass.registryPath);
    throw new ResolveError(
      `Path traversal detected: skill '${skillName}' links outside the repository.`
    );
  }
  const rawContent = await readSkillFile(place.path, pass.logger);
  return rawContent === undefined ? undefined : { place, rawContent };
}

/**
 * Load a skill from its SKILL.md, else from the file which it was imported from.
 * Undefined for a skill which has no such file.
 */
async function loadSkill(
  skillName: string,
  declared: Record<string, Value>,
  pass: NativeSkillPass
): Promise<PlacedSkill | undefined> {
  const { options, skillNodes } = pass;
  const skill = withoutPrsTexts(declared, skillNodes.get(skillName));
  const file = await findSkillFile(skillName, skill, pass);
  try {
    const loaded =
      file && (await fillFromSkillFile(skillName, skill, file.place, file.rawContent, pass));
    if (loaded) return withHeldPlaces(loaded, file.place.path, pass);
    if (isWrittenInPrs(skill)) options.onInlineSkill?.(skillName);
    const fillOptions = fillOptionsOf(skillName, pass);
    const refilled = await refillImportedSkill(skill, fillOptions);
    reportLostNames(recordedLostNames(skill), refilled?.skill ?? skill, fillOptions, options);
    reportQuotedFlags(recordedQuotedFlags(skill), refilled?.skill ?? skill, fillOptions, options);
    return refilled && withHeldPlaces(refilled, file?.place.path ?? '', pass);
  } catch (error: unknown) {
    throw skillLoadError(error, skillName, file?.place.path ?? recordedFile(skill)?.path ?? '');
  }
}

/** The skills to load. The name of a skill is a folder, so it must not lead to another place. */
function loadableSkills(
  skills: Record<string, Value>,
  logger: Logger
): [name: string, skill: Record<string, Value>][] {
  return Object.entries(skills).flatMap(([skillName, skill]) => {
    if (!isRecord(skill)) return [];
    if (isSafeSkillName(skillName)) return [[skillName, skill as Record<string, Value>]];
    logger.verbose(`Skipping skill with unsafe name: ${skillName}`);
    return [];
  });
}

/** The program with the loaded skills in its `@skills` block, which it may not have yet. */
function withLoadedSkills(
  ast: Program,
  skillsBlock: Block | undefined,
  content: ObjectContent | MixedContent,
  sourceFile: string,
  loadedSkills: ReadonlyMap<string, PlacedSkill>
): Program {
  const updatedSkillsBlock: Block = {
    ...(skillsBlock ?? {
      type: 'Block' as const,
      name: 'skills',
      loc: { file: sourceFile, line: 1, column: 1, offset: 0 },
    }),
    content,
  };
  const locations = new Map<string, Map<string, ValuePlace>>();
  const updates = new Map<string, PlacedUpdate>();
  const strings = new Map<string, SkillFrontmatterLocations['strings']>();
  for (const [skillName, loaded] of loadedSkills) {
    locations.set(skillName, loaded.locations);
    if (loaded.rawFrontmatter) updates.set(skillName, loaded.rawFrontmatter);
    strings.set(skillName, loaded.strings);
  }
  updatedSkillsBlock.canonicalBody = withNativeLocations(
    updatedSkillsBlock,
    locations,
    updates,
    strings
  );

  // Replace or add skills block in AST
  const blocks = skillsBlock
    ? ast.blocks.map((block) => (block === skillsBlock ? updatedSkillsBlock : block))
    : [...ast.blocks, updatedSkillsBlock];
  return { ...ast, blocks };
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
  options: NativeSkillOptions = {}
): Promise<Program> {
  const logger = options.logger ?? noopLogger;

  // Find @skills block (may not exist yet if auto-discovery adds skills)
  const skillsBlock = ast.blocks.find((b) => b.name === 'skills');
  const skillsContent = skillsBlock
    ? skillEntriesContent(skillsBlock.content)
    : makeObjectContent({}, sourceFile);
  const properties: Record<string, Value> = { ...skillsContent.properties };

  const isSkillsDir = isInSkillsDirectory(sourceFile);
  const folders = await findSkillFolders(isSkillsDir ? undefined : localPath, options);
  const hasAdded = addUndeclaredSkills(properties, folders, options, logger);
  if (Object.keys(properties).length === 0) return ast;

  const skillNodes = valueNodes(skillsBlock);
  const pass: NativeSkillPass = {
    registryPath,
    sourceFile,
    localPath,
    options,
    logger,
    warnings: options.deferWarnings === true ? noopLogger : logger,
    isSkillsDir,
    isLibraryStep: options.isReadAgain === true && options.owners?.isForeign(sourceFile) === true,
    picked: pickedSkill(options, properties, sourceFile),
    skillsBlock,
    skillNodes,
    valueNode: (skillName, key) => fieldValue(skillNodes.get(skillName), key),
    folders,
    sharedResources: await findSharedResources(
      localPath,
      registryPath,
      options?.registryProjectRoot,
      logger
    ),
  };
  const loadedSkills = new Map<string, PlacedSkill>();
  for (const [skillName, skill] of loadableSkills(properties, logger)) {
    const loaded = await loadSkill(skillName, skill, pass);
    if (!loaded) continue;
    loadedSkills.set(skillName, loaded);
    properties[skillName] = loaded.skill;
  }

  if (options.owners && !options.deferSealErrors) {
    checkNamesInOtherCase(properties, folders.sources, options.owners);
  }
  if (!hasAdded && loadedSkills.size === 0) return ast;
  const content = { ...skillsContent, properties };
  return withLoadedSkills(ast, skillsBlock, content, sourceFile, loadedSkills);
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
  ['onlyFor', ONLY_FOR_FRONTMATTER_KEY],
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
  if (node.type === 'ArrayValueNode')
    return { ...node, elements: node.elements.map((item, index) => place(item, index)) };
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

/** What a text in a list is, or the items of a list which is written as one text. */
function writtenItems(text: string): string[] {
  return [text.trim(), ...textList(skillTools(text))];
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
  { loc, strings, added = [] }: Pick<FilePart, 'loc' | 'strings' | 'added'>,
  path: FrontmatterString['path'] = []
): ValueNode {
  // A part which stays the same keeps its place
  const isSame = JSON.stringify(mixed.known) === JSON.stringify(mixed.filled);
  if (isSame && added.length === 0) return node;
  const value = valueNodeToValue(node);
  if (JSON.stringify(value) === JSON.stringify(mixed.filled)) {
    return placeInSkillFile(createValueNode(value, node.loc), loc, strings, path);
  }
  if (node.type !== 'ObjectValueNode') return node;
  const fields = node.fields.map((field) => {
    const fieldPath = [...path, field.name];
    if (added.includes(field.name)) {
      const own = createValueNode(valueNodeToValue(field.value), field.value.loc);
      return { ...field, value: placeInSkillFile(own, loc, strings, fieldPath) };
    }
    const part = mixedPart(mixed, field.name);
    if (!part) return field;
    const value = placeParts(field.value, part, { loc, strings }, fieldPath);
    return { ...field, value };
  });
  return { ...node, fields };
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
    const before = skillNode(block, name);
    const placedField = (field: ObjectFieldNode): ObjectFieldNode => {
      const written = found.get(field.name);
      if (!written) {
        const texts = strings?.get(ITEM_FIELDS.get(field.name) ?? '');
        const raw = found.get('__rawFrontmatter');
        return texts && raw
          ? { ...field, value: withSkillFilePlaces(field.value, texts, raw) }
          : field;
      }
      const hold = written.isHeld ? heldByOwnFile : (value: ValueNode): ValueNode => value;
      const value = createValueNode(valueNodeToValue(field.value), field.value.loc);
      const yamlKey = FRONTMATTER_KEYS.find(([key]) => key === field.name)?.[1];
      const texts = yamlKey ? strings?.get(yamlKey) : [];
      if (written.part) {
        return { ...field, value: hold(placeParts(field.value, written.part, written.part)) };
      }
      const placed = placeInSkillFile(value, written, texts);
      if (field.name !== '__rawFrontmatter') {
        return {
          ...field,
          value: withItemPlaces(hold(placed), fieldValue(before, field.name), texts),
        };
      }
      const update = frontmatterUpdates.get(name);
      if (update === undefined) return { ...field, value: hold(placed) };
      const parts = rawFrontmatterParts(update, (key) => {
        const value = node.fields.find((candidate) => candidate.name === skillKeyOf(key));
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
  onlyFor: ONLY_FOR_FRONTMATTER_KEY,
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
  assertRead: (path: string) => void,
  logger: Logger = noopLogger
): Promise<Record<string, Value>> {
  if (isEditorWork()) assertRead(dir);
  const commands: Record<string, Value> = {};
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      if (entry.isSymbolicLink()) continue;

      const cmdName = '/' + entry.name.replace(/\.md$/, '');
      const fullPath = resolve(dir, entry.name);

      try {
        assertRead(fullPath);
        const fileStat = await lstat(fullPath);
        if (fileStat.isSymbolicLink()) continue;
        if (fileStat.size > MAX_RESOURCE_SIZE) {
          logger.verbose(`Skipping oversized command file: ${entry.name}`);
          continue;
        }

        const content = await readSourceText(fullPath);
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
  // These folders are of the project, so no registry folder owns them
  const assertRead = (path: string): void => assertProjectRead(path, options?.registryProjectRoot);

  // Collect commands from discovery directories
  const allCommands: Record<string, Value> = {};

  // Local commands first
  const localCommands = await discoverCommandFiles(
    resolve(localPath, 'commands'),
    assertRead,
    logger
  );
  Object.assign(allCommands, localCommands);

  // Universal commands (don't overwrite local)
  if (options?.universalDir) {
    const universalCommandsDir = await resolveUniversalDiscoveryDir(localPath, options, 'commands');
    if (universalCommandsDir) {
      const universalCommands = await discoverCommandFiles(
        universalCommandsDir,
        assertRead,
        logger
      );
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
  const targetList = parseLegacyTargetList(line);
  if (targetList !== undefined) return targetList;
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

/**
 * Read a line with `only-for` in every form of YAML. A list which is not read would give the
 * entry to every target, so null, which stops the build, is the answer for any other place.
 */
function parseLegacyTargetList(line: string): { key: string; value: unknown } | null | undefined {
  const field = /^(["']?)only-for\1[ \t]*:(?=\s|$)/.exec(line);
  if (!field) return /^[?{].*only-for/.test(line) ? null : undefined;
  const value = parseDocument(line.slice(field[0].length), { logLevel: 'silent' });
  return value.errors.length > 0
    ? null
    : { key: ONLY_FOR_FRONTMATTER_KEY, value: value.toJS() as unknown };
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
 * Read an agent file as a compile does. Undefined for a file without frontmatter, and an error for
 * a field which cannot be read. The logger gets a warning when the header is no valid YAML.
 *
 * @internal
 */
export function parseAgentMd(
  content: string,
  sourceFile = '<agent>',
  logger?: Logger
): Record<string, Value> | undefined {
  const parsed = parseMarkdownFrontmatter(content, sourceFile, logger);
  return parsed ? agentPropsFromFrontmatter(parsed.fields, sourceFile) : undefined;
}

/**
 * Discover agent .md files from a directory.
 * Reads files with YAML frontmatter (name, description, tools, model)
 * and returns them as ObjectContent property entries for the @agents block.
 */
async function discoverAgentFiles(
  dir: string,
  assertRead: (path: string) => void,
  logger: Logger = noopLogger
): Promise<Record<string, { value: Value; source: string }>> {
  if (isEditorWork()) assertRead(dir);
  const agents: Record<string, { value: Value; source: string }> = {};
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
      if (entry.isSymbolicLink()) continue;

      const fullPath = resolve(dir, entry.name);

      try {
        assertRead(fullPath);
        const fileStat = await lstat(fullPath);
        if (fileStat.isSymbolicLink()) continue;
        if (fileStat.size > MAX_RESOURCE_SIZE) {
          logger.verbose(`Skipping oversized agent file: ${entry.name}`);
          continue;
        }

        const fileContent = await readSourceText(fullPath);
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
  // These folders are of the project, so no registry folder owns them
  const assertRead = (path: string): void => assertProjectRead(path, options?.registryProjectRoot);

  // Collect agents from discovery directories
  const allAgents: Record<string, Value> = {};
  const discoveredSources = new Map<string, string>();

  // Local agents first
  const localAgents = await discoverAgentFiles(resolve(localPath, 'agents'), assertRead, logger);
  for (const [name, agent] of Object.entries(localAgents)) {
    allAgents[name] = agent.value;
    discoveredSources.set(name, agent.source);
  }

  // Universal agents (don't overwrite local)
  if (options?.universalDir) {
    const universalAgentsDir = await resolveUniversalDiscoveryDir(localPath, options, 'agents');
    if (universalAgentsDir) {
      const universalAgents = await discoverAgentFiles(universalAgentsDir, assertRead, logger);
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

/** The seal errors of a merge, which also compare the frontmatter of the skill files. */
export function findSkillMergeErrors(
  before: readonly Block[],
  after: readonly Block[],
  local: Parameters<typeof findSealedMergeErrors>[2]
): ResolveError[] {
  return findSealedMergeErrors(before, after, local, (skill) =>
    frontmatterValues(skill['__rawFrontmatter'])
  );
}
