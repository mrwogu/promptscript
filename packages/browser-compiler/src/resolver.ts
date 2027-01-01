/**
 * Browser-compatible resolver for PromptScript files.
 *
 * Replaces the Node.js file-system-based Resolver with one that
 * uses an in-memory VirtualFileSystem.
 */

import { parse } from '@promptscript/parser';
import {
  noopLogger,
  type Logger,
  type CanonicalProgram,
  type Program,
  type PathReference,
  FileNotFoundError,
  ResolveError,
  CircularDependencyError,
  deepMerge,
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
  warnAboutLostExamples,
  warnAboutReplacedShortcuts,
  warnAboutLostExamplesAtPath,
  dropInternalSkillKeys,
  withoutInternalSkillKeys,
  withoutResolverKeys,
  isResolverSkillKey,
  deepClone,
  filterImportedSkills,
  AgentConflictError,
  ensureAgentProvenance,
  findAgentConflicts,
  applyOverride,
  findPhaseTargetErrors,
  recordRedefinedSkills,
  keepMergedReferenceSources,
  recordOverrideReferenceSources,
  appendSkillContent,
  blockBodyToContent,
  consumeInlineUses,
  hasPendingComposition,
  createPhaseComposer,
  inlineUseSkillNames,
  splitSkillExtension,
  getInlineUses,
  isTextContent,
  textList,
  appendText,
  INHERITANCE_MERGE_POLICY,
  findSealedMergeErrors,
  keepSeals,
  recordSeals,
  withForeignSeals,
  withoutSeals,
  inheritedSkills,
  mergeBlockCollections,
  bindParams,
  FilledText,
  getCanonicalBlockName,
  interpolateAST,
  getSyntaxFeatureUsages,
  normalizeBlockAliases,
  normalizeProgram,
  collectProvenanceEvents,
  collectCompositionProvenanceEvents,
  collectExtensionEvents,
  collectProvenanceValueEvents,
  ProvenanceHistory,
  emptyProvenance,
  toLegacyBlock,
  usesSequentialOperations,
  composeBlockBodies,
  prepareBlockContentForMerge,
  reconcileBlockBodyAtPath,
  contentBesideEntries,
  listContentAtPath,
  listContentOverList,
  withUniqueEntries,
  resolveUseImport,
  resolveAgentTargetPath,
  SKILL_REPLACE_PROPERTY_NAMES,
  withKeptTargetLists,
  withoutReplacedTargetLists,
  assertNotSealed,
  type TemplateContext,
  authoredFields,
  mergeMixedIntoSkillValue,
  keepsText,
  keepStringAtPath,
  isNodeOfType,
  isParserNode,
  splitImportVersion,
  assertVersionPlace,
  resolveGuardRequires,
  wrapResolveError,
  SKILL_APPEND_PROPERTIES,
  SKILL_MERGE_PROPERTIES,
  skillStrategy,
  stampSkillBaseSource,
  traceSkillProperty,
  withLayerTrace,
  type SkillLayerEntry,
} from '@promptscript/core';
import { VirtualFileSystem } from './virtual-fs.js';
import { resolveSkillComposition } from './skill-composition.js';
import { locateMissingImport } from './unloadable-import.js';
import type {
  TextContent,
  Block,
  SourceLocation,
  BlockContent,
  ObjectContent,
  ArrayContent,
  MixedContent,
  Value,
  ExtendBlock,
  InlineUseDeclaration,
  OverrideBlock,
  ParamArgument,
  ProvenanceEvent,
  ProvenanceTrace,
} from '@promptscript/core';

/**
 * Result of separating reserved (`only`/`exclude`/`includes`/`excludes`) `@use`
 * parameters from regular template parameters.
 */
interface ReservedParamsResult {
  only?: string[];
  exclude?: string[];
  includes?: string[];
  excludes?: string[];
  remaining: ParamArgument[];
}

type CompositionBlock = Block & {
  content: Extract<BlockContent, { type: 'ObjectContent' | 'MixedContent' }>;
};

function isCompositionBlock(block: Block): block is CompositionBlock {
  return (
    block.name === 'skills' &&
    (block.content.type === 'ObjectContent' || block.content.type === 'MixedContent')
  );
}

/**
 * Extract reserved `only`/`exclude`/`includes`/`excludes` parameters from a
 * `@use` argument list, returning them separately from the remaining template
 * parameters. Mirrors the logic in `@promptscript/resolver` so the playground
 * produces the same output as the CLI for filtered imports.
 */
function extractReservedParams(params: ParamArgument[] | undefined): ReservedParamsResult {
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
 * Filter an imported program's blocks by `only`/`exclude` lists.
 * Exactly one of `only` or `exclude` must be set; callers gate on this.
 * Returns a new array; does not mutate the input.
 */
function filterBlocksBy(
  blocks: Block[],
  options: { only?: string[]; exclude?: string[] }
): Block[] {
  if (options.only) {
    const allowSet = new Set(options.only.map(getCanonicalBlockName));
    return blocks.filter((b) => allowSet.has(b.name));
  }
  const denySet = new Set(options.exclude?.map(getCanonicalBlockName));
  return blocks.filter((b) => !denySet.has(b.name));
}

/**
 * Options for the browser resolver.
 *
 * @internal
 */
export interface BrowserResolverOptions {
  /** Virtual file system containing all files */
  fs: VirtualFileSystem;
  /** Whether to cache resolved ASTs. Defaults to true. */
  cache?: boolean;
  /** Logger for verbose/debug output */
  logger?: Logger;
  /**
   * Simulated environment variables for interpolation.
   * When provided, ${VAR} and ${VAR:-default} syntax in source files
   * will be replaced with values from this map.
   */
  envVars?: Record<string, string>;
  /** Virtual project root. Defaults to the directory of the entry file. */
  projectRoot?: string;
}

/**
 * Result of resolving a PromptScript file.
 *
 * @internal
 */
export interface ResolvedAST {
  /**
   * Immutable canonical AST used by compiler and validator stages.
   *
   * This is the primary resolved representation.
   */
  canonicalAst: CanonicalProgram | null;
  /**
   * Mutable compatibility projection for legacy integrations.
   *
   * @deprecated Use `canonicalAst` for new consumers.
   */
  ast: Program | null;
  /** List of all source files involved in resolution */
  sources: string[];
  /** Public source and composition provenance for final values */
  provenance: ProvenanceTrace;
  /** The files which contributed to each value, for the prompt bundles */
  contributions?: ProvenanceTrace;
  /** List of errors encountered during resolution */
  errors: ResolveError[];
}

function extensionError(err: unknown): ResolveError {
  if (err instanceof ResolveError) return err;
  const reason = err instanceof Error ? err.message : String(err);
  return wrapResolveError(err, `Extension resolution failed: ${reason}`);
}

/**
 * Import marker block prefix for storing imported content.
 */
const IMPORT_MARKER_PREFIX = '__import__';

function effectiveCompositionPath(blocks: readonly Block[], path: string): string {
  const parts = path.split('.');
  const root = parts[0];
  if (!root || parts.length < 2) return path;
  if (blocks.some((block) => block.name === `${IMPORT_MARKER_PREFIX}${root}`)) {
    return parts.slice(1).join('.');
  }
  return path;
}

function isValueRecord(value: unknown): value is Record<string, Value> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// ── Skill-aware merge strategy sets ──────────────────────────────────
//
// Mirrors the canonical CLI resolver in `@promptscript/resolver/extensions`
// so the playground produces the same output for `@extend skills.<name>`
// (and aliased `@extend alias.skills.<name>`) as `prs compile`. Without
// this, generic `deepMerge` concatenated TextContent properties like
// `content` instead of letting the overlay replace them.

/** Properties where the extension value replaces the base value. */
const SKILL_REPLACE_PROPERTIES = new Set<string>(SKILL_REPLACE_PROPERTY_NAMES);

/**
 * Type guard for values that should be treated as a skill object. The parser
 * emits nested object literals inside `@skills` as plain `Record<string, Value>`,
 * never as ObjectContent AST nodes — so any non-array, non-AST-node object
 * qualifies. A skill with a field called `type` is still a skill.
 */
function isSkillRecordCandidate(v: unknown): v is Record<string, Value> {
  return isValueRecord(v) && (!isParserNode(v) || isNodeOfType(v, 'ObjectContent'));
}

/**
 * The fields of an object, undefined for a list, a text or any other parsed node.
 * Mirrors `objectFields` in `@promptscript/resolver/extensions`.
 */
function objectFields(value: Value | undefined): Record<string, Value> | undefined {
  return isValueRecord(value) && !isParserNode(value) ? value : undefined;
}

interface InheritOptions {
  /** The parent is below the local blocks, so its values win. */
  readonly parentWins?: boolean;
  /** Gets the blocks of the parent before the merge, when its values do not win. */
  readonly onParent?: (blocks: Block[]) => void;
}

/** A result whose program is changed for the callers of the resolver. */
type EntryResult = Omit<ResolvedAST, 'ast'> & { ast: Program | null };

/** The result for the caller of the resolver. The cache keeps the seals for an importing file. */
function entryResult(result: EntryResult): EntryResult {
  if (!result.ast) return result;
  const errors = findPhaseTargetErrors(result.ast);
  const ast = withoutSeals(result.ast);
  if (ast === result.ast && errors.length === 0) return result;
  return { ...result, ast, errors: [...result.errors, ...errors] };
}

/** The registry or the installed package which has the file, or undefined for the project. */
function ownerOf(path: string): string | undefined {
  if (path.startsWith('@')) return '@';
  return /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+(?=\/)/.exec(path)?.[0];
}

/** The blocks with only the seals which the file must not change. */
function withSealsOfOthers(blocks: readonly Block[], absPath: string): Block[] {
  const reader = ownerOf(absPath);
  return withForeignSeals(blocks, (file) => {
    const owner = ownerOf(file);
    return owner !== undefined && owner !== reader;
  });
}

/** Record on a skill the change of one property. A change of its lists is recorded elsewhere. */
function tracedContent(
  before: BlockContent,
  merged: BlockContent,
  path: readonly string[],
  ext: ExtendBlock,
  { skillContext, isSkillList }: { skillContext: boolean; isSkillList: boolean }
): BlockContent {
  if (!skillContext || path.length < 2 || isSkillList) return merged;
  return traceSkillProperty(before, merged, path, ext);
}

/** What belongs to one call of `resolve`, also when two run at the same time. */
interface Resolution {
  /** Counts what parameters fill */
  readonly filled: FilledText;
  /** Results after the limit of `filled`. Another call may not get them */
  readonly limited: Map<string, ResolvedAST>;
}

/**
 * Browser-compatible resolver for PromptScript files with inheritance and import support.
 *
 * This resolver uses an in-memory virtual file system instead of Node.js fs.
 *
 * @internal
 */
export class BrowserResolver {
  private readonly fs: VirtualFileSystem;
  private readonly cache: Map<string, ResolvedAST>;
  private readonly resolving: Set<string>;
  private readonly cacheEnabled: boolean;
  private readonly logger: Logger;
  private readonly envVars?: Record<string, string>;
  private readonly projectRoot?: string;
  /** Directory of the outermost entry file, used when no project root is set. */
  private entryDir = '';

  constructor(options: BrowserResolverOptions) {
    this.projectRoot = options.projectRoot;
    this.fs = options.fs;
    this.cache = new Map();
    this.resolving = new Set();
    this.cacheEnabled = options.cache !== false;
    this.logger = options.logger ?? noopLogger;
    this.envVars = options.envVars;
  }

  /**
   * Resolve a PromptScript file and all its dependencies.
   *
   * @param entryPath - Path to the entry file
   * @returns Resolved AST with sources and errors
   */
  async resolve(entryPath: string): Promise<ResolvedAST> {
    return this.resolveFile(entryPath, { filled: new FilledText(), limited: new Map() });
  }

  private async resolveFile(entryPath: string, resolution: Resolution): Promise<ResolvedAST> {
    const absPath = this.normalizePath(entryPath);

    // Check for circular dependency
    if (this.resolving.has(absPath)) {
      this.logger.debug(`Circular dependency detected: ${absPath}`);
      throw new CircularDependencyError([...this.resolving, absPath]);
    }

    const isEntry = this.resolving.size === 0;
    if (isEntry) {
      const entryDir = this.dirname(absPath);
      // Composed skill markers are relative to the entry directory when no
      // project root is set, so cached results from another entry are stale.
      if (this.projectRoot === undefined && entryDir !== this.entryDir) {
        this.cache.clear();
      }
      this.entryDir = entryDir;
    }

    // Check cache
    const cached = resolution.limited.get(absPath) ?? this.cache.get(absPath);
    if (this.cacheEnabled && cached) {
      this.logger.debug(`Cache hit: ${absPath}`);
      return isEntry ? entryResult(cached) : cached;
    }
    this.resolving.add(absPath);
    this.logger.verbose(`Parsing ${absPath}`);

    try {
      const result = await this.doResolve(absPath, resolution);

      if (this.cacheEnabled) {
        this.logger.debug(`Cache store: ${absPath}`);
        const cache = resolution.filled.isExceeded ? resolution.limited : this.cache;
        cache.set(absPath, result);
      }

      return isEntry ? entryResult(result) : result;
    } finally {
      this.resolving.delete(absPath);
    }
  }

  /**
   * Normalize a path for consistent lookups.
   */
  private normalizePath(path: string): string {
    let normalized = path.replace(/\\/g, '/');

    // Remove leading slash
    if (normalized.startsWith('/')) {
      normalized = normalized.slice(1);
    }

    // Add .prs extension if missing
    if (!normalized.endsWith('.prs')) {
      normalized = `${normalized}.prs`;
    }

    return normalized;
  }

  /**
   * Resolve a PathReference to a normalized path.
   */
  private resolveRef(ref: PathReference, fromFile: string): string {
    if (ref.isRelative) {
      // Get directory of the current file
      const dir = this.dirname(fromFile);
      // Resolve relative path
      return this.normalizePath(this.joinPath(dir, ref.raw));
    }

    assertVersionPlace(ref.raw);

    // Registry path: @namespace/path
    if (ref.raw.startsWith('@')) {
      const match = /^@([a-zA-Z_][a-zA-Z0-9_-]*)\/(.+)$/.exec(splitImportVersion(ref.raw).path);
      if (match && match[1] && match[2]) {
        const namespace = match[1];
        const segments = match[2];
        const fileName = segments.endsWith('.prs') ? segments : `${segments}.prs`;
        return `@${namespace}/${fileName}`;
      }
    }

    return this.normalizePath(ref.raw);
  }

  /**
   * Get directory name from a path.
   */
  private dirname(path: string): string {
    const lastSlash = path.lastIndexOf('/');
    return lastSlash === -1 ? '' : path.slice(0, lastSlash);
  }

  /**
   * Join path segments.
   */
  private joinPath(...segments: string[]): string {
    const parts: string[] = [];

    for (const segment of segments) {
      if (!segment) continue;

      const subParts = segment.split('/');
      for (const part of subParts) {
        if (part === '..') {
          if (parts.length === 0) {
            throw new Error(
              `Path traversal outside project root is not allowed: ${segments.join('/')}`
            );
          }
          parts.pop();
        } else if (part !== '.' && part !== '') {
          parts.push(part);
        }
      }
    }

    return parts.join('/');
  }

  /**
   * Perform the actual resolution.
   */
  private async doResolve(absPath: string, resolution: Resolution): Promise<ResolvedAST> {
    const sources: string[] = [absPath];
    const errors: ResolveError[] = [];
    const provenanceEvents: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(provenanceEvents);

    // Load and parse file
    const parseData = this.loadAndParse(absPath, sources, errors);
    if (!parseData.ast) {
      return {
        ast: null,
        canonicalAst: null,
        sources,
        errors,
        provenance: emptyProvenance(absPath),
      };
    }

    let ast = stampSkillBaseSource(dropInternalSkillKeys(parseData.ast, this.logger), absPath);
    const sequentialOperations = this.usesSequentialOperationsAfterComposition(ast, absPath);
    ast = normalizeBlockAliases(ast, {
      preserveDeclarationOrder: sequentialOperations,
    });
    ast = ensureAgentProvenance(ast, absPath);

    const localBlocks = ast.blocks;
    const writtenBlocks = normalizeProgram(ast).blocks;
    let parentBlocks: Block[] = [];
    let orderedFile: string | undefined;
    if (sequentialOperations) {
      orderedFile = absPath;
      ast = await this.resolveSequentialOperations(
        ast,
        absPath,
        resolution,
        sources,
        errors,
        history,
        provenanceEvents
      );
    } else {
      ast = await this.resolveInherit(
        ast,
        absPath,
        resolution,
        sources,
        errors,
        { onParent: (blocks) => (parentBlocks = blocks) },
        history
      );
      history.followBlocks({ before: parentBlocks, after: ast.blocks });
      ast = await this.resolveImports(ast, absPath, resolution, sources, errors, history);
    }

    // Legacy phase order resolves inline composition after top-level imports.
    if (!sequentialOperations) {
      history.declare(writtenBlocks, ast.blocks);
      const sealed = inheritedSkills(parentBlocks, localBlocks, ast.blocks);
      ast = await this.resolveComposition(
        ast,
        absPath,
        resolution,
        sources,
        errors,
        provenanceEvents,
        inlineUseSkillNames(localBlocks, this.logger)
      );
      errors.push(...findSealedMergeErrors(sealed, ast.blocks, localBlocks));
    }

    // Apply extensions
    if (!sequentialOperations && ast.extends.length > 0) {
      this.logger.debug(`Applying ${ast.extends.length} extension(s)`);
    }
    if (!sequentialOperations) {
      try {
        ast = await this.applyExtends(ast, async (extension, before, extended, skillNames) => {
          provenanceEvents.push(
            ...collectExtensionEvents(
              extension,
              effectiveCompositionPath(before, extension.targetPath),
              { before, after: extended.blocks }
            )
          );
          let composed = extended;
          if (hasPendingComposition(extended.blocks)) {
            // The composition skips a skill which is only a text, so warn about it
            inlineUseSkillNames(extended.blocks, this.logger);
            composed = await this.resolveComposition(
              extended,
              absPath,
              resolution,
              sources,
              errors,
              provenanceEvents,
              skillNames
            );
            errors.push(...findSealedMergeErrors(before, composed.blocks, extension));
          }
          history.followExtension(
            { before, after: composed.blocks },
            extension.loc,
            extension.canonicalBody
          );
          return composed;
        });
      } catch (err) {
        errors.push(extensionError(err));
      }
    }

    // Resolve guard requires dependencies
    ast = resolveGuardRequires(ast, { maxDepth: 3 });

    ast = recordSeals(ast, absPath);

    this.logger.debug(`Resolved ${sources.length} source file(s)`);
    const written = withoutSeals(ast);
    return {
      ast,
      canonicalAst: normalizeProgram(written),
      sources: [...new Set(sources)],
      ...history.collect(written, absPath, orderedFile),
      errors,
    };
  }

  /**
   * Select operation semantics from the complete reachable source graph.
   *
   * A lower-version entry file can compose a source that requires ordered
   * operations. Inspect dependencies before normalizing or resolving the
   * entry file so imports and local declarations use the effective mode.
   */
  private usesSequentialOperationsAfterComposition(ast: Program, absPath: string): boolean {
    return this.inspectOperationMode(ast, absPath, new Set([absPath]));
  }

  private inspectOperationMode(ast: Program, absPath: string, visited: Set<string>): boolean {
    if (usesSequentialOperations(ast)) return true;

    const references = [
      ...(ast.inherit ? [ast.inherit.path] : []),
      ...ast.uses.map((use) => use.path),
      ...ast.blocks.flatMap((block) => getInlineUses(block).map((use) => use.path)),
      ...ast.extends.flatMap((extension) => {
        const content = extension.content;
        if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') {
          return [];
        }
        return (content.inlineUses ?? []).map((use) => use.path);
      }),
    ];

    for (const reference of references) {
      let dependencyPath: string;
      try {
        dependencyPath = this.resolveRef(reference, absPath);
      } catch {
        // The normal resolution pass reports invalid references.
        continue;
      }
      if (visited.has(dependencyPath)) continue;
      visited.add(dependencyPath);

      const dependency = this.loadAndParse(dependencyPath, [], []);
      if (
        dependency.ast &&
        this.inspectOperationMode(
          dependency.ast,
          dependency.ast.loc.file || dependencyPath,
          visited
        )
      ) {
        return true;
      }
    }

    return false;
  }

  private async resolveSequentialOperations(
    ast: Program,
    absPath: string,
    resolution: Resolution,
    sources: string[],
    errors: ResolveError[],
    history: ProvenanceHistory,
    provenanceEvents: ProvenanceEvent[]
  ): Promise<Program> {
    const operations = normalizeProgram(ast).operations;
    const localBlockNames = new Set<string>();
    let result: Program = {
      ...ast,
      inherit: undefined,
      uses: [],
      blocks: [],
      extends: [],
      overrides: [],
      syntaxFeatures: getSyntaxFeatureUsages(ast),
    };

    const composer = createPhaseComposer(
      (program, skillNames) =>
        this.resolveComposition(
          program,
          absPath,
          resolution,
          sources,
          errors,
          provenanceEvents,
          skillNames
        ),
      errors,
      (blocks) => withSealsOfOthers(blocks, absPath)
    );

    for (const operation of operations) {
      const { blocks: blocksBefore } = result;
      switch (operation.type) {
        case 'InheritOperation':
          result = await this.resolveInherit(
            {
              ...result,
              inherit: deepClone(operation.declaration) as unknown as NonNullable<
                Program['inherit']
              >,
            },
            absPath,
            resolution,
            sources,
            errors,
            { parentWins: true },
            history
          );
          result = await composer.composeAgain(result, blocksBefore);
          break;
        case 'UseOperation':
          result = await this.resolveImports(
            {
              ...result,
              uses: [deepClone(operation.declaration) as unknown as Program['uses'][number]],
            },
            absPath,
            resolution,
            sources,
            errors,
            history
          );
          result = { ...result, uses: [] };
          break;
        case 'BlockOperation': {
          const block = toLegacyBlock(operation.block, { preserveCanonicalBody: true });
          result = {
            ...result,
            blocks: localBlockNames.has(block.name)
              ? [...result.blocks, block]
              : recordRedefinedSkills(
                  result.blocks,
                  keepMergedReferenceSources(
                    result.blocks,
                    [block],
                    mergeBlockCollections(result.blocks, [block], {
                      content: INHERITANCE_MERGE_POLICY,
                      outputOrder: 'base',
                      localFile: block.loc.file,
                    })
                  ),
                  block.loc.file
                ),
          };
          localBlockNames.add(block.name);
          result = await composer.compose(result, inlineUseSkillNames([block], this.logger));
          errors.push(...findSealedMergeErrors(blocksBefore, result.blocks, [block]));
          break;
        }
        case 'ExtendOperation': {
          const written: ExtendBlock = {
            type: 'ExtendBlock',
            targetPath: operation.extension.targetPath,
            content: blockBodyToContent(operation.extension.body),
            canonicalBody: deepClone(operation.extension.body),
            ...(operation.extension.replacements
              ? {
                  replacements: operation.extension.replacements.map(
                    (replacement) =>
                      deepClone(replacement) as unknown as NonNullable<
                        ExtendBlock['replacements']
                      >[number]
                  ),
                }
              : {}),
            loc: deepClone(operation.extension.loc),
          };
          const { extension, addUses, skillNames } = splitSkillExtension(
            written,
            effectiveCompositionPath(result.blocks, written.targetPath),
            this.logger
          );
          try {
            const { blocks: blocksToExtend } = result;
            result = {
              ...result,
              blocks: this.applyExtend(result.blocks, extension),
            };
            provenanceEvents.push(
              ...collectExtensionEvents(
                extension,
                effectiveCompositionPath(result.blocks, extension.targetPath),
                { before: blocksToExtend, after: result.blocks }
              )
            );
            const composed = addUses(result);
            // The composition skips a skill which is only a text, so warn about it
            if (!skillNames) inlineUseSkillNames(composed.blocks, this.logger);
            result = await composer.compose(composed, skillNames);
            errors.push(...findSealedMergeErrors(blocksBefore, result.blocks, extension));
          } catch (error) {
            errors.push(
              error instanceof ResolveError
                ? error
                : wrapResolveError(
                    error,
                    `Extension resolution failed: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                    extension.loc
                  )
            );
          }
          break;
        }
        case 'OverrideOperation': {
          const override: OverrideBlock = {
            type: 'OverrideBlock',
            targetPath: operation.override.targetPath,
            replacement: deepClone(
              operation.override.replacement
            ) as unknown as OverrideBlock['replacement'],
            loc: deepClone(operation.override.loc),
          };
          try {
            const replaced = applyOverride(result, override, {
              importMarkerPrefix: IMPORT_MARKER_PREFIX,
              logger: this.logger,
            });
            result = {
              ...replaced,
              blocks: keepSeals(
                result.blocks,
                recordRedefinedSkills(
                  result.blocks,
                  recordOverrideReferenceSources(result.blocks, replaced.blocks, absPath),
                  absPath
                )
              ),
            };
            if (override.replacement.type === 'BlockReplacement') {
              provenanceEvents.push(
                ...collectProvenanceEvents(
                  override.replacement.body,
                  effectiveCompositionPath(result.blocks, override.targetPath),
                  'override',
                  override.loc,
                  'replaced',
                  'replace'
                )
              );
            } else {
              provenanceEvents.push(
                ...collectProvenanceValueEvents(
                  override.replacement.value,
                  effectiveCompositionPath(result.blocks, override.targetPath),
                  override.replacement.value.loc
                )
              );
            }
            // The composition skips a skill which is only a text, so warn about it
            inlineUseSkillNames(result.blocks, this.logger);
            result = await composer.compose(result);
            errors.push(...findSealedMergeErrors(blocksBefore, result.blocks, override));
          } catch (error) {
            errors.push(
              error instanceof ResolveError
                ? error
                : wrapResolveError(
                    error,
                    `Override resolution failed: ${
                      error instanceof Error ? error.message : String(error)
                    }`,
                    override.loc
                  )
            );
          }
          break;
        }
      }
      history.follow({ before: blocksBefore, after: result.blocks }, operation);
    }

    return {
      ...result,
      blocks: result.blocks.filter((block) => !block.name.startsWith(IMPORT_MARKER_PREFIX)),
      inherit: undefined,
      uses: ast.uses,
      extends: [],
      overrides: [],
      syntaxFeatures: getSyntaxFeatureUsages(result),
    };
  }

  /**
   * Load and parse a file.
   */
  private loadAndParse(
    absPath: string,
    _sources: string[],
    errors: ResolveError[]
  ): { ast: Program | null } {
    let source: string;
    try {
      source = this.fs.read(absPath);
    } catch {
      errors.push(new FileNotFoundError(absPath));
      return { ast: null };
    }

    // Configure parsing options
    const parseOptions: Parameters<typeof parse>[1] = { filename: absPath };

    // Enable environment variable interpolation if envVars are provided
    if (this.envVars && Object.keys(this.envVars).length > 0) {
      parseOptions.interpolateEnv = true;
      parseOptions.envProvider = (name: string) => this.envVars?.[name];
    }

    const parseResult = parse(source, parseOptions);

    for (const err of parseResult.errors) {
      errors.push(wrapResolveError(err, err.message));
    }

    return { ast: parseResult.ast };
  }

  /**
   * Resolve @inherit declaration.
   */
  private async resolveInherit(
    ast: Program,
    absPath: string,
    resolution: Resolution,
    sources: string[],
    errors: ResolveError[],
    { parentWins = false, onParent }: InheritOptions = {},
    history: ProvenanceHistory
  ): Promise<Program> {
    if (!ast.inherit) {
      return ast;
    }

    const parentPath = this.resolveRef(ast.inherit.path, absPath);
    this.logger.verbose(`Resolving inherit: ${ast.inherit.path.raw}`);
    this.logger.verbose(`  → ${parentPath}`);

    try {
      const parent = await this.resolveFile(parentPath, resolution);
      sources.push(...parent.sources);
      errors.push(
        ...locateMissingImport(
          parent.errors,
          ast.inherit.path,
          parentPath,
          ast.inherit.loc,
          this.fs
        )
      );
      history.addImport(parent, {
        operation: 'inherit',
        source: deepClone(ast.inherit.loc),
        target: parentPath,
        reference: ast.inherit.path.raw,
      });

      if (parent.ast) {
        // Handle parameterized inheritance (template interpolation)
        let resolvedParent = parent.ast;
        if (parent.ast.meta?.params || ast.inherit.params) {
          this.logger.debug(`Binding template parameters for ${parentPath}`);
          try {
            const params = bindParams(
              ast.inherit.params,
              parent.ast.meta?.params,
              parentPath,
              ast.inherit.loc
            );

            if (params.size > 0) {
              const ctx: TemplateContext = {
                params,
                sourceFile: parentPath,
                args: ast.inherit.params,
                filled: resolution.filled,
              };
              resolvedParent = interpolateAST(parent.ast, ctx);
              this.logger.debug(`Interpolated ${params.size} parameter(s)`);
            }
          } catch (err) {
            errors.push(
              wrapResolveError(
                err,
                err instanceof Error ? err.message : String(err),
                ast.inherit.loc
              )
            );
            return ast;
          }
        }

        this.logger.debug(`Merging with parent AST`);
        const inherited = this.resolveInheritance(resolvedParent, ast);
        const blocks = parentWins
          ? recordRedefinedSkills(
              ast.blocks,
              keepMergedReferenceSources(
                resolvedParent.blocks,
                ast.blocks,
                mergeBlockCollections(ast.blocks, resolvedParent.blocks, {
                  content: INHERITANCE_MERGE_POLICY,
                  outputOrder: 'base',
                  localFile: ast.loc.file,
                })
              ),
              resolvedParent.loc.file,
              resolvedParent.blocks
            )
          : recordRedefinedSkills(resolvedParent.blocks, inherited.blocks, ast.loc.file);
        history.mergeImport(
          resolvedParent.blocks,
          { before: ast.blocks, after: blocks },
          () => parentWins
        );
        if (parentWins) {
          errors.push(
            ...findSealedMergeErrors(resolvedParent.blocks, blocks, ast.blocks),
            // The parent wins here, so it can change a skill which an earlier @use imported
            ...findSealedMergeErrors(withSealsOfOthers(ast.blocks, absPath), blocks, ast.inherit)
          );
        } else {
          onParent?.(resolvedParent.blocks);
        }
        return { ...inherited, blocks };
      }
    } catch (err) {
      if (err instanceof CircularDependencyError) {
        throw err;
      }
      if (err instanceof AgentConflictError) {
        errors.push(err);
        return ast;
      }
      errors.push(
        wrapResolveError(
          err,
          `Failed to resolve parent: ${err instanceof Error ? err.message : String(err)}`
        )
      );
    }

    return ast;
  }

  /**
   * Resolve @use imports.
   */
  private async resolveImports(
    ast: Program,
    absPath: string,
    resolution: Resolution,
    sources: string[],
    errors: ResolveError[],
    history: ProvenanceHistory
  ): Promise<Program> {
    let result = ast;

    for (const use of ast.uses) {
      const importPath = this.resolveRef(use.path, absPath);
      this.logger.verbose(`Resolving import: ${use.path.raw}`);
      this.logger.verbose(`  → ${importPath}`);

      try {
        const imported = await this.resolveFile(importPath, resolution);
        sources.push(...imported.sources);
        errors.push(
          ...locateMissingImport(imported.errors, use.path, importPath, use.loc, this.fs)
        );
        history.addImport(imported, {
          operation: 'use',
          source: deepClone(use.loc),
          target: importPath,
          reference: use.path.raw,
          ...(use.alias ? { alias: use.alias } : {}),
        });

        if (imported.ast) {
          // Handle parameterized imports (template interpolation)
          let resolvedImport = imported.ast;

          // Extract reserved params (only/exclude/includes/excludes) before they reach bindParams
          const { only, exclude, includes, excludes, remaining } = extractReservedParams(
            use.params
          );

          if (imported.ast.meta?.params || remaining.length > 0) {
            this.logger.debug(`Binding template parameters for ${importPath}`);
            try {
              const params = bindParams(
                remaining.length > 0 ? remaining : undefined,
                imported.ast.meta?.params,
                importPath,
                use.loc
              );

              if (params.size > 0) {
                const ctx: TemplateContext = {
                  params,
                  sourceFile: importPath,
                  args: remaining,
                  filled: resolution.filled,
                };
                resolvedImport = interpolateAST(imported.ast, ctx);
                this.logger.debug(`Interpolated ${params.size} parameter(s)`);
              }
            } catch (err) {
              errors.push(
                wrapResolveError(err, err instanceof Error ? err.message : String(err), use.loc)
              );
              continue;
            }
          }

          // Apply block filtering (post-interpolation) so the playground
          // matches the CLI's `only:` / `exclude:` semantics.
          if (only || exclude) {
            this.logger.debug(
              `Filtering blocks: ${only ? `only=[${only.join(',')}]` : `exclude=[${exclude!.join(',')}]`}`
            );
            resolvedImport = {
              ...resolvedImport,
              blocks: filterBlocksBy(resolvedImport.blocks, { only, exclude }),
            };
          }
          // Apply skill filtering (post-interpolation, post-block-filter)
          if (includes || excludes) {
            this.logger.debug(
              `Filtering skills: ${includes ? `includes=[${includes.join(',')}]` : `excludes=[${excludes!.join(',')}]`}`
            );
            resolvedImport = filterImportedSkills(resolvedImport, { includes, excludes });
          }

          this.logger.debug(`Merging import${use.alias ? ` as "${use.alias}"` : ''}`);
          const { blocks: blocksBefore } = result;
          result = resolveUseImport(result, use, resolvedImport);
          history.mergeImport(
            resolvedImport.blocks,
            { before: blocksBefore, after: result.blocks },
            // Of two equal skills the first one stays
            (block) => block !== 'skills'
          );
        }
      } catch (err) {
        if (err instanceof CircularDependencyError) {
          throw err;
        }
        if (err instanceof AgentConflictError) {
          errors.push(err);
          continue;
        }
        errors.push(
          wrapResolveError(
            err,
            `Failed to resolve import: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      }
    }

    return result;
  }

  /**
   * Resolve inline @use declarations within @skills blocks (skill composition).
   *
   * Mirrors the CLI resolver's resolveComposition: loads each inline @use
   * sub-skill through the full resolver pipeline, extracts its skill
   * definition and context blocks, and composes them into the parent skill
   * as numbered phase sections.
   */
  private async resolveComposition(
    ast: Program,
    absPath: string,
    resolution: Resolution,
    sources: string[],
    errors: ResolveError[],
    provenanceEvents: ProvenanceEvent[] = [],
    skillNames?: ReadonlySet<string>
  ): Promise<Program> {
    try {
      const inlineUses = ast.blocks
        .filter(isCompositionBlock)
        .flatMap(
          (block) => block.content.inlineUses?.map((declaration) => ({ block, declaration })) ?? []
        );
      ast = await resolveSkillComposition(ast, {
        currentFile: absPath,
        projectRoot: this.projectRoot ?? this.entryDir,
        skillNames,
        filled: resolution.filled,
        resolvePath: (ref: string, fromFile: string): string => {
          // Build a PathReference-like object matching the parser's shape
          const isRelative = ref.startsWith('./') || ref.startsWith('../');
          const segments = ref.split('/').filter((s) => s !== '.' && s !== '..');

          const pathRef: PathReference = {
            type: 'PathReference',
            raw: ref,
            segments,
            isRelative,
            loc: { file: fromFile, line: 1, column: 1, offset: 0 },
          };

          return this.resolveRef(pathRef, fromFile);
        },
        resolveFile: async (subPath: string, use: InlineUseDeclaration): Promise<Program> => {
          const subResult = await this.resolveFile(subPath, resolution);
          if (subResult.sources.length > 0) {
            sources.push(...subResult.sources);
          }
          errors.push(
            ...locateMissingImport(subResult.errors, use.path, subPath, use.loc, this.fs)
          );
          if (!subResult.ast) {
            throw new ResolveError(`Failed to resolve sub-skill: ${subPath}`);
          }
          return subResult.ast;
        },
      });
      for (const { content } of ast.blocks.filter(isCompositionBlock)) {
        for (const [skillName, skillValue] of Object.entries(content.properties)) {
          if (!isValueRecord(skillValue)) continue;
          const composed = skillValue['__composedFrom'];
          if (!Array.isArray(composed)) continue;
          provenanceEvents.push(
            ...collectCompositionProvenanceEvents(
              composed,
              inlineUses,
              (declaration) => this.resolveRef(declaration.path, absPath),
              skillName
            )
          );
        }
      }
    } catch (err) {
      if (err instanceof ResolveError) {
        errors.push(err);
      } else {
        errors.push(
          wrapResolveError(
            err,
            `Skill composition failed: ${err instanceof Error ? err.message : String(err)}`
          )
        );
      }
      ast = consumeInlineUses(ast);
    }

    return ast;
  }

  /**
   * Clear the resolution cache.
   */
  clearCache(): void {
    this.cache.clear();
  }

  // ============================================================
  // Inheritance Resolution (ported from @promptscript/resolver)
  // ============================================================

  /**
   * Resolve inheritance by merging a parent program into a child program.
   */
  private resolveInheritance(parent: Program, child: Program): Program {
    const conflicts = findAgentConflicts(child, parent, parent.loc.file, child.inherit?.loc);
    if (conflicts.length > 0) {
      throw new AgentConflictError(conflicts, child.inherit?.loc);
    }

    return {
      ...child,
      meta:
        parent.meta && child.meta
          ? {
              ...child.meta,
              fields: deepMerge(parent.meta.fields, child.meta.fields),
            }
          : (child.meta ?? parent.meta),
      blocks: keepMergedReferenceSources(
        parent.blocks,
        child.blocks,
        mergeBlockCollections(parent.blocks, child.blocks, {
          content: INHERITANCE_MERGE_POLICY,
          outputOrder: 'base',
          localFile: child.loc.file,
        })
      ),
      inherit: undefined,
      uses: child.uses,
      extends: child.extends,
      agentProvenance:
        parent.agentProvenance || child.agentProvenance
          ? [...(parent.agentProvenance ?? []), ...(child.agentProvenance ?? [])]
          : undefined,
      syntaxFeatures: [...getSyntaxFeatureUsages(parent), ...getSyntaxFeatureUsages(child)],
    };
  }

  // ============================================================
  // Import Resolution (ported from @promptscript/resolver)
  // ============================================================

  // ============================================================
  // Extension Resolution (ported from @promptscript/resolver)
  // ============================================================

  /**
   * Apply all @extend blocks to resolve extensions.
   */
  private async applyExtends(
    ast: Program,
    onExtensionApplied?: (
      extension: ExtendBlock,
      previousBlocks: readonly Block[],
      extended: Program,
      skillNames?: ReadonlySet<string>
    ) => Promise<Program>
  ): Promise<Program> {
    let result: Program = { ...ast, syntaxFeatures: getSyntaxFeatureUsages(ast) };

    for (const written of ast.extends) {
      const { blocks } = result;
      const { extension, addUses, skillNames } = splitSkillExtension(
        written,
        effectiveCompositionPath(blocks, written.targetPath),
        this.logger
      );
      const extended = addUses({ ...result, blocks: this.applyExtend(blocks, extension) });
      result = (await onExtensionApplied?.(extension, blocks, extended, skillNames)) ?? extended;
    }

    return {
      ...result,
      blocks: result.blocks.filter((b) => !b.name.startsWith(IMPORT_MARKER_PREFIX)),
      extends: [],
    };
  }

  /**
   * Apply a single @extend block.
   */
  private applyExtend(blocks: Block[], ext: ExtendBlock): Block[] {
    const pathParts = ext.targetPath.split('.');
    const rootName = pathParts[0];

    let targetName = rootName;
    let deepPath = pathParts.slice(1);

    // Aliased imports are merged into the un-aliased namespace by
    // resolveUses; the aliased `__import__alias.<name>` copies are stripped
    // at the end of applyExtends. Redirect alias.<block> targets to the
    // un-aliased block so the @extend modifies the surviving copy.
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
    const namespace = importMarker ? (rootName ?? '') : '';
    const agentPath =
      agentProperties && (targetName === 'agents' || !importMarker)
        ? resolveAgentTargetPath(pathParts, agentsIndex, namespace, agentProperties)
        : undefined;
    if (agentPath) {
      targetName = 'agents';
      deepPath = agentPath;
    }

    const skillContext = targetName === 'skills';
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
      return blocks;
    }

    const found = blocks[idx];
    if (!found) {
      return blocks;
    }

    const extension = skillContext ? withoutInternalSkillKeys(ext, deepPath, this.logger) : ext;
    if (!extension) return blocks;
    const target = withoutReplacedTargetLists(found, deepPath, extension);

    if (skillContext) {
      this.assertSkillPathCanExtend(target.content, deepPath, extension);
    }

    const extended = this.mergeExtension(
      target,
      deepPath,
      extension,
      replacementKeys,
      skillContext
    );
    const merged = skillContext
      ? { ...extended, content: appendSkillContent(target, extended.content, deepPath, extension) }
      : extended;
    assertEntryTexts(target.name, target.content, merged.content, ext.loc);
    warnAboutReplacedShortcuts(target, merged, ext.loc, this.logger);

    return [...blocks.slice(0, idx), withKeptTargetLists(found, merged), ...blocks.slice(idx + 1)];
  }

  private assertSkillPathCanExtend(content: BlockContent, path: string[], ext: ExtendBlock): void {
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

    const properties = isNodeOfType(skill, 'ObjectContent') ? skill.properties : skill;
    assertNotSealed(properties['sealed'], propertyName, ext.loc);
  }

  /**
   * Merge extension content into a block.
   */
  private mergeExtension(
    block: Block,
    path: string[],
    written: ExtendBlock,
    replacementKeys: ReadonlySet<string>,
    skillContext: boolean
  ): Block {
    if (path.length === 0) {
      const baseContent = prepareBlockContentForMerge(block.canonicalBody, block.content);
      const extensionContent = prepareBlockContentForMerge(written.canonicalBody, written.content);
      const content = skillContext
        ? this.mergeSkillsBlockContent(baseContent, extensionContent)
        : this.mergeExtendContent(baseContent, extensionContent, replacementKeys);
      return {
        ...block,
        content,
        canonicalBody: composeBlockBodies(
          block.canonicalBody,
          written.canonicalBody,
          baseContent,
          extensionContent,
          content,
          block.name
        ),
      };
    }

    // Never overwrite resolver-generated metadata
    if (skillContext && isResolverSkillKey(path[1] ?? '')) return block;

    const ext = withUniqueEntries(written);
    // A skill's own `items` keeps the rules of the skill
    const joinsItems = !(skillContext && path[1] === 'items');
    const list =
      skillContext && path.length > 1
        ? listContentAtPath(
            ext.canonicalBody,
            block.content,
            path,
            ext.content.loc,
            path.length === 2 && SKILL_APPEND_PROPERTIES.has(path[1]!),
            joinsItems
          )
        : listContentOverList(ext.canonicalBody, block.content, path, ext.content.loc);
    const isSkill = skillContext && path.length === 1;
    const newContent = isSkill
      ? withoutResolverKeys(ext.content)
      : contentBesideEntries(ext.canonicalBody, ext.content, block.content, path, joinsItems);
    // A list for a property of a skill has the rules of the property
    const isSkillList = skillContext && list !== undefined && path.length === 2;
    const extContent: BlockContent = isSkillList
      ? { type: 'ObjectContent', properties: { [path[1]!]: list.elements }, loc: list.loc }
      : (list ?? newContent);
    if (skillContext) {
      warnAboutLostExamplesAtPath(block.content, path, list ?? ext.content, this.logger);
    }
    const merged = this.mergeAtPath(
      block.content,
      isSkillList ? path.slice(0, 1) : path,
      extContent,
      replacementKeys,
      skillContext,
      joinsItems
    );
    const kept = keepStringAtPath(block.name, path, block.content, merged);
    const content = tracedContent(block.content, kept, path, ext, { skillContext, isSkillList });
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

  private mergeSkillsBlockContent(target: BlockContent, ext: BlockContent): BlockContent {
    if (
      (target.type !== 'ObjectContent' && target.type !== 'MixedContent') ||
      ext.type !== 'ObjectContent'
    ) {
      return this.mergeExtendContent(target, ext);
    }

    const properties = { ...target.properties };
    for (const [skillName, extValue] of Object.entries(ext.properties)) {
      let extContent: ObjectContent | undefined;
      if (isNodeOfType(extValue, 'ObjectContent')) {
        extContent = extValue;
      } else if (isSkillRecordCandidate(extValue)) {
        extContent = { type: 'ObjectContent', properties: extValue, loc: ext.loc };
      }

      if (!extContent) {
        throw new ResolveError(
          `Skill '${skillName}' extension must use named object fields so sealed property semantics can be enforced.`,
          ext.loc
        );
      }
      properties[skillName] = this.mergeExtendValue(
        properties[skillName],
        withoutResolverKeys(extContent),
        new Set(),
        true
      );
    }

    return {
      ...target,
      properties,
      ...this.mergeAuxiliaryContent(target, ext),
    };
  }

  /**
   * Merge content at a deep path.
   */
  private mergeAtPath(
    content: BlockContent,
    path: string[],
    extContent: BlockContent,
    replacementKeys: ReadonlySet<string>,
    skillContext: boolean,
    joinsItems = true
  ): BlockContent {
    if (path.length === 0) {
      return this.mergeExtendContent(content, extContent, replacementKeys);
    }

    const currentKey = path[0];
    if (!currentKey) {
      return this.mergeExtendContent(content, extContent, replacementKeys);
    }

    const rest = path.slice(1);
    const write = (target: Value | undefined, content = extContent): Value =>
      this.mergeExtendValue(target, content, replacementKeys, skillContext);
    const next = (value: Value): Value =>
      this.mergeAtPathValue(value, rest, extContent, replacementKeys, skillContext, joinsItems);
    const below = (key: string, value: Value): Value =>
      stepIntoItems(joinsItems ? key : '', value, next) ?? next(value);

    if (content.type === 'ObjectContent' || content.type === 'MixedContent') {
      const existing = content.properties[currentKey];

      if (rest.length === 0) {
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

      if (existing && typeof existing === 'object') {
        return {
          ...content,
          properties: {
            ...content.properties,
            [currentKey]: below(currentKey, existing),
          },
        };
      }

      return {
        ...content,
        properties: {
          ...content.properties,
          [currentKey]: this.buildPathValue(rest, extContent),
        },
      };
    }

    return content;
  }

  /**
   * Merge at path within a Value.
   */
  private mergeAtPathValue(
    value: Value,
    path: string[],
    extContent: BlockContent,
    replacementKeys: ReadonlySet<string>,
    skillContext: boolean,
    joinsItems = true
  ): Value {
    // Caller (mergeAtPath / self-recursion) guarantees path is non-empty
    // and split('.') never yields empty segments for validated input.
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return this.buildPathValue(path, extContent);
    }

    const currentKey = path[0]!;
    // In a skill an object replaces a text, as in the object form
    const onText = skillContext ? 'replace-text' : 'keep-text';
    const step = stepIntoValue(value, currentKey, extContent.loc, onText);

    const rest = path.slice(1);
    const { existing } = step;
    if (rest.length > 0) {
      if (existing === undefined) return step.write(this.buildPathValue(rest, extContent));
      const next = (value: Value): Value =>
        this.mergeAtPathValue(value, rest, extContent, replacementKeys, skillContext, joinsItems);
      // The text at the end of a list `items` keeps its text, also in a skill
      const nextInList = (element: Value): Value =>
        isTextContent(element)
          ? this.mergeAtPathValue(element, rest, extContent, replacementKeys, false, joinsItems)
          : next(element);
      return step.write(
        stepIntoItems(joinsItems ? currentKey : '', existing, nextInList) ?? next(existing)
      );
    }
    const merge = (target: Value | undefined, content: BlockContent): Value =>
      this.mergeExtendValue(target, content, replacementKeys);
    const write = (target: Value | undefined, content = extContent): Value => {
      if (skillContext && content.type === 'ObjectContent') {
        return this.mergeIntoSkillValue(target, content);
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

  /** Merge an object into a value below a skill. Its keys are names of the author. */
  private mergeIntoSkillValue(existing: Value | undefined, ext: ObjectContent): Value {
    const mergeFieldsOf = (fields: Record<string, Value>): Value | undefined =>
      mergeSkillField(existing, fields, ext.loc);
    // A value with a text keeps its dash entries apart from its fields
    const merged =
      (isNodeOfType(existing, 'MixedContent')
        ? mergeFieldsOf(ext.properties)
        : mergeWithEntries(existing, ext, mergeFieldsOf)) ?? this.extractValue(ext);
    if (!isNodeOfType(existing, 'MixedContent')) return merged;
    const auxiliary = this.mergeAuxiliaryContent(existing, ext);
    return { ...(merged as Record<string, Value>), ...auxiliary } as unknown as Value;
  }

  /**
   * Build a nested object from a path and final value.
   */
  private buildPathValue(path: string[], extContent: BlockContent): Value {
    if (path.length === 0) {
      return this.extractValue(extContent);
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
      current[lastKey] = this.extractValue(extContent);
    }

    return result;
  }

  /**
   * Extract a Value from BlockContent.
   */
  private extractValue(content: BlockContent): Value {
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
  private mergeExtendValue(
    existing: Value | undefined,
    extContent: BlockContent,
    replacementKeys: ReadonlySet<string> = new Set(),
    skillContext: boolean = false
  ): Value {
    if (existing === undefined) {
      return this.extractValue(extContent);
    }
    if (keepsText(existing, extContent)) {
      return existing;
    }

    // Skill-aware merging: when overlaying a skill inside a `@skills` block,
    // apply replace/append/merge strategies per property name instead of
    // running everything through generic deepMerge (which would concatenate
    // TextContent properties like `content` and silently keep base text).
    if (skillContext && extContent.type === 'ObjectContent' && isSkillRecordCandidate(existing)) {
      return this.mergeSkillValue(existing, extContent);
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
        ...this.mergeAuxiliaryContent(existingMixed, extContent),
      } as unknown as Value;
    }
    if (existingMixed && extContent.type === 'TextContent') {
      return {
        ...(deepClone(existingMixed) as unknown as MixedContent),
        text: appendText(existingMixed.text, deepClone(extContent)),
      } as unknown as Value;
    }

    if (Array.isArray(existing) && extContent.type === 'ArrayContent') {
      return uniqueConcat(existing, extContent.elements);
    }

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
        ...this.mergeAuxiliaryContent(
          existingMixed ?? {
            type: 'ObjectContent',
            properties: targetProperties,
            loc: extContent.loc,
          },
          extContent
        ),
      } as unknown as Value;
    }

    if (isTextContent(existing) && extContent.type === 'TextContent') {
      return appendText(existing, extContent);
    }

    return this.extractValue(extContent);
  }

  /**
   * Skill-aware merge — applies replace/append/shallow-merge strategies per
   * property name. Mirrors `mergeSkillValue` in `@promptscript/resolver`.
   *
   * Returns a plain `Record<string, Value>` so the result matches the shape
   * the parser uses for nested skill objects.
   */
  private mergeSkillValue(existing: Record<string, Value>, ext: ObjectContent): Value {
    const base: Record<string, Value> = { ...existing };
    const sealed = base['sealed'];
    const trace: SkillLayerEntry[] = [];
    for (const [key, extVal] of Object.entries(ext.properties)) {
      if (isResolverSkillKey(key)) continue;
      // Block overrides of sealed replace-strategy properties
      assertNotSealed(sealed, key, ext.loc);
      base[key] = this.mergeSkillProperty(key, base[key], extVal, ext.loc);
      trace.push({ property: key, source: ext.loc.file, ...skillStrategy(key) });
    }
    // Dash entries next to an `items` field are kept apart from it, and both are its value
    return withLayerTrace(plainFields({ ...ext, properties: base }), trace);
  }

  /** Merge one value with the strategy of its name. */
  private mergeSkillProperty(
    key: string,
    base: Value | undefined,
    ext: Value,
    loc: SourceLocation
  ): Value {
    if (base !== undefined && keepsText(base, ext)) return base;
    if (SKILL_APPEND_PROPERTIES.has(key)) return this.mergeAppended(key, base, ext, loc);
    if (SKILL_MERGE_PROPERTIES.has(key)) return this.mergeFields(base, ext);
    if (SKILL_REPLACE_PROPERTIES.has(key)) {
      const tools = key === 'allowedTools' ? changedSkillTools(base, ext) : undefined;
      return tools ?? deepClone(ext);
    }
    return mergeSkillField(base, ext, loc) ?? deepClone(ext);
  }

  /**
   * Put the fields of the overlay after the ones of the base. For an equal name
   * the overlay replaces the whole field, in its place. The overlay wins when
   * one side is not an object.
   */
  private mergeFields(base: Value | undefined, ext: Value): Value {
    const overlay = deepClone(ext);
    const baseFields = objectFields(base);
    const extFields = objectFields(overlay);
    return baseFields && extFields ? { ...baseFields, ...extFields } : overlay;
  }

  /** Merge an append-strategy property: lists are joined, examples are merged by name. */
  private mergeAppended(
    key: string,
    base: Value | undefined,
    ext: Value,
    loc: SourceLocation
  ): Value {
    const isExamples = key === 'examples';
    if (isExamples) warnAboutLostExamples(base, ext, loc, this.logger);
    const joined = appendSkillList(base, ext, this.logger);
    if (joined) return joined;
    return isExamples ? this.mergeFields(base, ext) : deepClone(ext);
  }

  /**
   * Merge two BlockContent objects for extensions.
   */
  private mergeAuxiliaryContent(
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

  private mergeExtendContent(
    target: BlockContent,
    ext: BlockContent,
    replacementKeys: ReadonlySet<string> = new Set()
  ): BlockContent {
    if (target.type === ext.type) {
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
            ...this.mergeAuxiliaryContent(target as ObjectContent, ext),
          } as ObjectContent;
        case 'ArrayContent':
          return {
            ...ext,
            elements: uniqueConcat((target as ArrayContent).elements, ext.elements),
          };
        case 'MixedContent': {
          const targetMixed = target as MixedContent;
          const mergedText = ext.text ? appendText(targetMixed.text, ext.text) : targetMixed.text;
          return {
            ...ext,
            text: mergedText,
            properties: mergeExtendFields(
              targetMixed.properties,
              ext.properties,
              replacementKeys,
              ext.loc
            ),
            ...this.mergeAuxiliaryContent(targetMixed, ext),
          } as MixedContent;
        }
      }
    }

    if (target.type === 'ObjectContent' && ext.type === 'TextContent') {
      return {
        type: 'MixedContent',
        text: ext,
        properties: (target as ObjectContent).properties,
        ...this.mergeAuxiliaryContent(target, {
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
        ...this.mergeAuxiliaryContent(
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

    if (target.type === 'MixedContent' && ext.type === 'TextContent') {
      const mixed = target as MixedContent;
      return {
        ...mixed,
        text: appendText(mixed.text, ext),
      };
    }

    if (target.type === 'MixedContent' && ext.type === 'ObjectContent') {
      const mixed = target as MixedContent;
      return {
        ...mixed,
        properties: mergeExtendFields(mixed.properties, ext.properties, replacementKeys, ext.loc),
        ...this.mergeAuxiliaryContent(mixed, ext),
      };
    }

    if (target.type === 'ObjectContent' && ext.type === 'MixedContent') {
      return {
        ...ext,
        properties: mergeExtendFields(target.properties, ext.properties, replacementKeys, ext.loc),
        ...this.mergeAuxiliaryContent(target, ext),
      };
    }

    return deepClone(ext);
  }
}
