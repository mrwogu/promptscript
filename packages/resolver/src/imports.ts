import type { Program, Block, ParamArgument } from '@promptscript/core';
import {
  filterImportedSkills,
  getCanonicalBlockName,
  IMPORT_MARKER_PREFIX,
  resolveUseImport,
  textList,
} from '@promptscript/core';

export { IMPORT_MARKER_PREFIX };
export const resolveUses = resolveUseImport;

/**
 * Check if a block name is an import marker.
 *
 * @internal
 */
export function isImportMarker(blockName: string): boolean {
  return blockName.startsWith(IMPORT_MARKER_PREFIX);
}

/**
 * Get the alias from an import marker block name.
 *
 * @internal
 */
export function getImportAlias(blockName: string): string | undefined {
  if (!isImportMarker(blockName)) {
    return undefined;
  }

  const withoutPrefix = blockName.slice(IMPORT_MARKER_PREFIX.length);
  const dotIndex = withoutPrefix.indexOf('.');
  return dotIndex === -1 ? withoutPrefix : withoutPrefix.slice(0, dotIndex);
}

/**
 * Get the original block name from an aliased import block.
 *
 * @internal
 */
export function getOriginalBlockName(blockName: string): string | undefined {
  if (!isImportMarker(blockName)) {
    return undefined;
  }

  const withoutPrefix = blockName.slice(IMPORT_MARKER_PREFIX.length);
  const dotIndex = withoutPrefix.indexOf('.');
  return dotIndex === -1 ? undefined : withoutPrefix.slice(dotIndex + 1);
}

// ============================================================
// @use Block Filtering
// ============================================================

/**
 * Result of extracting reserved parameters from @use arguments.
 */
export interface ReservedParamsResult {
  /** Block names to include (mutually exclusive with exclude) */
  only?: string[];
  /** Block names to exclude (mutually exclusive with only) */
  exclude?: string[];
  /** Skill names to include (mutually exclusive with excludes) */
  includes?: string[];
  /** Skill names to exclude (mutually exclusive with includes) */
  excludes?: string[];
  /** Remaining non-reserved parameters for template interpolation */
  remaining: ParamArgument[];
}

/**
 * Extract reserved parameters (only, exclude, includes, excludes) from @use
 * param arguments. These are consumed by the resolver for filtering and must
 * not be passed to bindParams (which would throw UnknownParamError).
 *
 * Only extracts when the value is an array. Non-array values are left in
 * remaining for the validator (PS021) to report as type errors.
 */
export function extractReservedParams(params: ParamArgument[] | undefined): ReservedParamsResult {
  if (!params || params.length === 0) {
    return { remaining: [] };
  }

  const remaining: ParamArgument[] = [];
  let only: string[] | undefined;
  let exclude: string[] | undefined;
  let includes: string[] | undefined;
  let excludes: string[] | undefined;

  for (const param of params) {
    if (param.name === 'only' && Array.isArray(param.value)) {
      only = textList(param.value);
    } else if (param.name === 'exclude' && Array.isArray(param.value)) {
      exclude = textList(param.value);
    } else if (param.name === 'includes' && Array.isArray(param.value)) {
      includes = textList(param.value);
    } else if (param.name === 'excludes' && Array.isArray(param.value)) {
      excludes = textList(param.value);
    } else {
      remaining.push(param);
    }
  }

  return { only, exclude, includes, excludes, remaining };
}

/**
 * Filter options for block-level @use filtering.
 *
 * @internal
 */
export interface BlockFilterOptions {
  /** Keep only these block names */
  only?: string[];
  /** Remove these block names */
  exclude?: string[];
}

/**
 * Filter an array of blocks based on only/exclude criteria.
 * Returns a new array; does not mutate the input.
 *
 * @internal
 */
export function filterBlocks(blocks: Block[], options: BlockFilterOptions): Block[] {
  if (options.only) {
    const allowSet = new Set(options.only.map(getCanonicalBlockName));
    return blocks.filter((b) => allowSet.has(b.name));
  }

  if (options.exclude) {
    const denySet = new Set(options.exclude.map(getCanonicalBlockName));
    return blocks.filter((b) => !denySet.has(b.name));
  }

  return blocks;
}

/**
 * Filter options for skill-level @use filtering.
 *
 * @internal
 */
export interface SkillFilterOptions {
  /** Keep only these skill names */
  includes?: string[];
  /** Remove these skill names */
  excludes?: string[];
}

/**
 * Filter the @skills block within a program based on includes/excludes criteria.
 * Individual skills are filtered by name, a text beside them stays. Other blocks
 * are left untouched.
 *
 * Does not mutate the input (important for cached ASTs).
 *
 * @internal
 */
export function filterSkillsBlock(program: Program, options: SkillFilterOptions): Program {
  return filterImportedSkills(program, options);
}
