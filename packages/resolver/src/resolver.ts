import { existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { lstat, readdir, readlink, realpath } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parse } from '@promptscript/parser';
import {
  dropInternalSkillKeys,
  noopLogger,
  type Logger,
  type Block,
  type BlockContent,
  type CanonicalProgram,
  type ExtendBlock,
  type OverrideBlock,
  type Program,
  type Value,
  type Lockfile,
  type ParseError,
  type PathReference,
  type SourceLocation,
  ResolveError,
  CircularDependencyError,
  FileNotFoundError,
  ErrorCode,
  bindParams,
  FilledText,
  applyOverride,
  findPhaseTargetErrors,
  interpolateAST,
  blockBodyToContent,
  consumeInlineUses,
  hasPendingComposition,
  createPhaseComposer,
  inlineUseSkillNames,
  splitSkillExtension,
  deepClone,
  AgentConflictError,
  ensureAgentProvenance,
  getInlineUses,
  getSyntaxFeatureUsages,
  INHERITANCE_MERGE_POLICY,
  keepSeals,
  recordSeals,
  withForeignSeals,
  inheritedSkills,
  keepMergedReferenceSources,
  mergeBlockCollections,
  recordOverrideReferenceSources,
  normalizeProgram,
  collectCompositionProvenanceEvents,
  collectExtensionEvents,
  collectProvenanceEvents,
  collectProvenanceValueEvents,
  ProvenanceHistory,
  emptyProvenance,
  findReplacedSkillFiles,
  findSkills,
  reconcileBlockBody,
  FILE_PATH_KEY,
  FILE_VALUES_KEY,
  isPlainObject,
  isTextContent,
  toLegacyBlock,
  type ProvenanceEvent,
  type ProvenanceTrace,
  usesSequentialOperations,
  type TemplateContext,
  resolveGuardRequires,
  splitImportVersion,
  wrapResolveError,
  stampSkillBaseSource,
  recordRedefinedSkills,
  sourceUrls,
  OriginRecord,
  type InheritDeclaration,
  type UseDeclaration,
} from '@promptscript/core';
import { missingReferenceFolders } from './reference-checkout.js';
import {
  keepingSkillFileWarnings,
  skillFileWarnings,
  withSkillFileWarnings,
} from './skill-file-warnings.js';
import {
  FileLoader,
  type LoaderOptions,
  REGISTRY_MARKER_PREFIX,
  buildRegistryMarker,
  parseRegistryMarker,
} from './loader.js';
import { resolveInheritance } from './inheritance.js';
import {
  IMPORT_MARKER_PREFIX,
  resolveUses,
  extractReservedParams,
  filterBlocks,
  filterSkillsBlock,
} from './imports.js';
import { applyExtend } from './extensions.js';
import {
  ImportPathError,
  importPathError,
  shownPlace,
  withPlace,
  withShownPlaces,
} from './import-place.js';
import {
  findSkillExtensionTargets,
  withFileFlags,
  fileFieldValues,
  resolveNativeSkills,
  resolveNativeCommands,
  resolveNativeAgents,
  parseSkillMd,
  suppressedRegistryInputs,
  placeImportedSkills,
  recordFileValues,
  rememberSkillSource,
  skillNameFromPath,
  type NativeSkillOptions,
  findSkillMergeErrors,
} from './skills.js';
import { withReferencedFiles } from './referenced-files.js';
import { collectSkillResources, toSkillResourceValues } from './skill-resources.js';
import { detectContentType } from './content-detector.js';
import { fileLoc, makeBlock, makeObjectContent, makeTextContent } from './ast-factory.js';
import {
  recordOverriddenContent,
  withoutContentChanges,
  withoutContentKeys,
  recordOverriddenReferences,
} from './extended-content.js';
import { createSkillDeclarer, type SkillDeclarer } from './found-skills.js';
import { normalizeBlockAliases } from './normalize.js';
import {
  resolveSkillComposition,
  type CompositionOptions,
  type CompositionResolutionContext,
  type ResolvedCompositionFile,
} from './skill-composition.js';
import { GitRegistry, isGitLockError, isSemverRange, normalizeGitTimeout } from './git-registry.js';
import {
  CACHE_METADATA_FILE,
  RegistryCache,
  isRegistryCheckout,
  readRecordedCommit,
  writeRegistryMeta,
} from './registry-cache.js';
import {
  assertCheckoutLock,
  CheckoutTakenOverError,
  hasLostCheckout,
  waitForCheckout,
  withCheckoutLock,
} from './checkout-lock.js';
import { folderIdentity, replaceFolder } from './checkout-swap.js';
import { aliasUrls, isListedRepository, unknownRepositoryError } from './known-repositories.js';
import { hashContent, isInsideCachePath, isRealPathInside } from './reference-hasher.js';
import { discoverNativeContent } from './auto-discovery.js';
import { isWithoutGit } from './without-git.js';
import {
  checkEditorTime,
  countResolvedFile,
  countReusedFile,
  countText,
  EditorLimitError,
  editorReads,
  readSourceBytes,
  readSourceText,
  runWithEditorLimits,
  type ResolvedCost,
} from './editor-limits.js';
import { ImportTargets } from './import-targets.js';
import {
  hasGitSegment,
  isEditorRegistry,
  isRepositoryTarget,
  isWithin,
  mayLookAt,
  LinkRefusedError,
  realOf,
  registryBoundOf,
} from './repository-files.js';
import { findFallbackUrl, findRegistryEntry } from './alias-resolver.js';
import {
  hasFilesOfFolder,
  loadVendorManifest,
  readCheckedOutCommit,
  resolveVendoredRepository,
  verifyGitRepositoryCheckout,
  type VendorManifest,
} from './vendor-manifest.js';
import { SkillOwners } from './skill-owners.js';
import { reservedKeyErrors, withoutReservedKeys } from './reserved-keys.js';
import { redactRepoUrl } from './git-url-utils.js';
import { findLockedDependency, repositoryKey, sameRepositoryUrls } from './lock-credentials.js';

/**
 * Wrap a parse error as PS2000 and keep the parser error as its cause,
 * so the parser code (for example PS1000) is not lost.
 */
function fromParseError(error: ParseError): ResolveError {
  return new ResolveError(error.message, error.location, ErrorCode.RESOLVE_ERROR, error);
}

function effectiveCompositionPath(
  blocks: readonly Program['blocks'][number][],
  path: string
): string {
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

/** What the statements of one file add to, and how its skills are composed and declared. */
interface StatementImports {
  sources: string[];
  dependencies: Set<string>;
  errors: ResolveError[];
  history: ProvenanceHistory;
  provenanceEvents: ProvenanceEvent[];
  /** Set when the statements are applied in the order in which they are written */
  orderedFile?: string;
  compositionContext?: CompositionResolutionContext;
  declareFound: SkillDeclarer;
}

interface NativeDiscovery {
  /** Set for an `@inherit` target which reads the sources of its own project */
  inheritedLocalPath: string | undefined;
  localDiscoveryPath: string;
  discoveryOptions: NativeSkillOptions;
  skillDiscoveryOptions: NativeSkillOptions;
}

type CompositionBlock = Program['blocks'][number] & {
  content: Extract<BlockContent, { type: 'ObjectContent' | 'MixedContent' }>;
};

/** What a composition takes from the resolution of its file. */
interface CompositionRun {
  absPath: string;
  sources: string[];
  dependencies: Set<string>;
  errors: ResolveError[];
  context: ResolutionContext;
  provenanceEvents: ProvenanceEvent[];
  compositionContext?: Pick<CompositionOptions, 'resolutionStack' | 'depth' | 'skillNames'>;
}

function isCompositionBlock(block: Program['blocks'][number]): block is CompositionBlock {
  return (
    block.name === 'skills' &&
    (block.content.type === 'ObjectContent' || block.content.type === 'MixedContent')
  );
}

/** The skills with phases, each with its `__composedFrom`. */
function composedSkills(ast: Program): [string, Value[]][] {
  return ast.blocks
    .filter(isCompositionBlock)
    .flatMap(({ content }) => Object.entries(content.properties))
    .flatMap(([name, skill]): [string, Value[]][] => {
      const composed = isValueRecord(skill) ? skill['__composedFrom'] : undefined;
      return Array.isArray(composed) ? [[name, composed]] : [];
    });
}

function addParsedSkillMetadata(
  skillProps: Record<string, Value>,
  parsed: ReturnType<typeof parseSkillMd>,
  file: string
): void {
  if (parsed.params !== undefined) skillProps['params'] = parsed.params as unknown as Value;
  if (parsed.inputs !== undefined) skillProps['inputs'] = parsed.inputs as unknown as Value;
  if (parsed.outputs !== undefined) skillProps['outputs'] = parsed.outputs as unknown as Value;
  if (parsed.references !== undefined) {
    skillProps['references'] = parsed.references as unknown as Value;
  }
  if (parsed.scripts !== undefined) skillProps['scripts'] = parsed.scripts as unknown as Value;
  if (parsed.license !== undefined) skillProps['license'] = parsed.license;
  if (parsed.compatibility !== undefined) skillProps['compatibility'] = parsed.compatibility;
  if (parsed.metadata !== undefined) {
    skillProps['metadata'] = parsed.metadata as unknown as Value;
  }
  if (parsed.allowedTools !== undefined) {
    skillProps['allowedTools'] = parsed.allowedTools as unknown as Value;
  }
  if (parsed.onlyFor !== undefined) skillProps['onlyFor'] = parsed.onlyFor;
  if (parsed.rawFrontmatter !== undefined) {
    skillProps['__rawFrontmatter'] = parsed.rawFrontmatter;
  }
  recordFileValues(skillProps, file);
}

/**
 * An import reference for a message: a registry marker starts with its URL.
 * Any other reference is a local path and stays as it is.
 */
function redactRef(ref: string): string {
  return ref.startsWith(REGISTRY_MARKER_PREFIX)
    ? REGISTRY_MARKER_PREFIX + redactRepoUrl(ref.slice(REGISTRY_MARKER_PREFIX.length))
    : ref;
}

/**
 * The name which composition keeps for an inline import of another repository. It ends up in
 * the AST and in messages, so it holds no user part of the URL. Two URLs which differ only
 * there get a number.
 */
function shownImportPath(
  { repoUrl, version }: { repoUrl: string; version: string },
  fileName: string,
  marker: string,
  imports: Map<string, string>
): string {
  const repository = repositoryKey(redactRepoUrl(repoUrl));
  const suffix = version ? `@${version}` : '';
  const name = `${repository}${suffix}`;
  for (let copy = 1; ; copy++) {
    const number = copy > 1 ? `~${copy}` : '';
    const path = `${REGISTRY_MARKER_PREFIX}${name}${number}/${fileName}`;
    if ((imports.get(path) ?? marker) === marker) {
      imports.set(path, marker);
      return path;
    }
  }
}

/**
 * Options for the resolver.
 */
export interface ResolverOptions extends LoaderOptions {
  /**
   * Called before each import from a Git repository is looked up in the lockfile,
   * also for the imports of registry files. `prs lock` adds the pin here.
   */
  onRegistryImport?: (repoUrl: string, version: string, from?: string) => Promise<void>;
  /**
   * Repositories which a registry file may import, beside those of `registries`, the
   * lockfile and the imports of the project files.
   */
  knownRepositories?: readonly string[];
  /** Entry files of the project, whose imports are known also when another file is resolved. */
  projectEntries?: readonly string[];
  /** Whether to cache resolved ASTs. Defaults to true. */
  cache?: boolean;
  /** Refuse remote registry clones and cache metadata writes. */
  readOnly?: boolean;
  /** Logger for verbose/debug output */
  logger?: Logger;
  /** Options for native skill resolution */
  skills?: NativeSkillOptions;
  /** Maximum depth for guard requires resolution. Defaults to 3. */
  guardRequiresDepth?: number;
  /** Base directory for the registry cache (defaults to ~/.promptscript/cache) */
  cacheDir?: string;
  /** The Git repository which `registryPath` is a checkout of, when the registry is one */
  registryRepository?: { directory: string; urls: readonly string[] };
  /** Vendored registry directory to prefer over cache and network access */
  vendorDir?: string;
  /** Repository roots that use a cache layout other than RegistryCache */
  referenceRoots?: Record<string, string[]>;
  /**
   * Map from `@use` source `path.raw` to a target output directory.
   * Provides a config-driven default for skills imported via @use when no
   * inline `into "<path>"` clause is present on the directive.
   */
  skillTargets?: Record<string, string>;
  /**
   * The text of a file which is open in an editor and not saved yet, `undefined` for the
   * text on the disk. It is asked only for a `.prs` file of the project which exists and may
   * be read, never for Markdown or a copy of a registry. Call `invalidate` when a text changes.
   * An editor has to use `createEditorResolver`, because a normal resolver can start Git for an
   * import which somebody just types, and it has no limits.
   */
  unsavedText?: (path: string) => string | undefined;
}

/**
 * Result of resolving a PromptScript file.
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
  /** Where each source file comes from. Policies read this record only */
  origins?: OriginRecord;
  /**
   * The repositories whose files were read, but not compared with their commit. Every result of
   * `createEditorResolver` has this list, and no other one.
   */
  unverified?: readonly string[];
  /** The real file of each import, for this file and the files which it imports */
  imports?: ImportTargets;
  /** Public source and composition provenance for final values */
  provenance: ProvenanceTrace;
  /** The files which contributed to each value, for the prompt bundles */
  contributions?: ProvenanceTrace;
  /** Files and directories read while resolving the AST */
  dependencies?: string[];
  /** List of errors encountered during resolution */
  errors: ResolveError[];
}

type PreflightRegistryImport =
  | {
      readonly type: 'result';
      readonly result: ResolvedAST;
      readonly importedBeforeInherit?: readonly string[];
      readonly unverified: readonly string[];
    }
  | {
      readonly type: 'error';
      readonly error: unknown;
      readonly importedBeforeInherit?: readonly string[];
      readonly unverified: readonly string[];
    };

/** Cache key prefix for a file resolved as the entry, not as an import. */
const ENTRY_CACHE_PREFIX = '\0entry:';
// An @inherit target can read the native sources of its own project, see inheritedLocalPath.
const INHERIT_CACHE_PREFIX = '\0inherit:';

interface ParsedFile {
  readonly ast: Program;
  readonly errors: readonly ResolveError[];
}

interface ResolutionContext {
  /** How often the files had changed at the start, see `Resolver.changes` */
  readonly changes: number;
  readonly resolving: Set<string>;
  /** Counts what parameters fill, for the whole resolution */
  readonly filled: FilledText;
  /** Results after the limit of `filled` or of old files. Another resolution may not get them */
  readonly limited: Map<string, ResolvedAST>;
  /** The files of the imports of the file which is resolved now */
  readonly imports: ImportTargets;
  /** Skills which a child file imported before inheriting this file; registry fallbacks skip them. */
  readonly importedBeforeInherit?: readonly string[];
  readonly preflightRegistryImports: Map<string, PreflightRegistryImport>;
  readonly operationModeCache: Map<string, boolean>;
  readonly parsedFiles: Map<string, ParsedFile>;
  /** The registry files of this resolution, by their path. */
  readonly registryFiles: Map<string, RegistryOrigin>;
  /** Markers of inline imports in registry files, by the path that composition uses. */
  readonly inlineRegistryImports: Map<string, string>;
  /** Where a registry file writes an import of a repository, by its marker. */
  readonly registryFileImports: Map<string, SourceLocation>;
  /** The repositories which the project files of this resolution import, once somebody asked. */
  readonly projectRepositories: { found?: Promise<string[]> };
  /** The repositories which were read without Git, in the order of the reads. */
  readonly unverified: string[];
}

/** The repository checkout that a registry file was read from. */
interface RegistryOrigin {
  repoUrl: string;
  version: string;
  root: string;
}

/** What a resolver for an editor tells and counts again when it uses a stored result. */
interface ReusableWork {
  readonly unverified: readonly string[];
  readonly cost: ResolvedCost;
}

/** Whether a parsed file has an inline `@use`, so its result depends on the composition depth. */
function hasInlineUses(ast: Program): boolean {
  return [...ast.blocks, ...ast.extends].some(({ content }) => {
    if (content.type !== 'ObjectContent' && content.type !== 'MixedContent') return false;
    return (content.inlineUses?.length ?? 0) > 0;
  });
}

/** Whether a parsed file asks the resolver to do anything with other blocks or files. */
function hasStatements(ast: Program): boolean {
  return (
    Boolean(ast.inherit) ||
    ast.uses.length > 0 ||
    ast.extends.length > 0 ||
    (ast.overrides?.length ?? 0) > 0 ||
    ast.blocks.some((block) => getInlineUses(block).length > 0)
  );
}

/** Every import path which a file writes. */
function importReferences(ast: Program): PathReference[] {
  return [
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
    ...(ast.overrides ?? []).flatMap(({ replacement }) =>
      replacement.type === 'BlockReplacement'
        ? replacement.body.entries.flatMap((entry) =>
            entry.type === 'InlineUseEntry'
              ? [{ ...entry.declaration.path, segments: [...entry.declaration.path.segments] }]
              : []
          )
        : []
    ),
  ];
}

async function isLink(path: string): Promise<boolean> {
  const stat = await lstat(path).catch(() => undefined);
  return stat?.isSymbolicLink() === true;
}

/** Tells whether a file or folder may be read. */
type MayRead = (path: string) => boolean | Promise<boolean>;

/** Whether a link at or below the path names a file of the repository which is not there. */
async function hasAbsentTarget(path: string, repository: string): Promise<boolean> {
  const stat = await lstat(path).catch(() => undefined);
  if (stat?.isSymbolicLink()) {
    const target = resolve(dirname(path), await readlink(path));
    return !existsSync(target) && isRepositoryTarget(target, resolve(repository));
  }
  if (!stat?.isDirectory()) return false;
  for (const name of await readdir(path)) {
    if (!hasGitSegment(name) && (await hasAbsentTarget(join(path, name), repository))) return true;
  }
  return false;
}

function createResolutionContext(changes: number): ResolutionContext {
  return {
    changes,
    imports: new ImportTargets(),
    projectRepositories: {},
    registryFiles: new Map(),
    inlineRegistryImports: new Map(),
    registryFileImports: new Map(),
    resolving: new Set(),
    filled: new FilledText(),
    limited: new Map(),
    preflightRegistryImports: new Map(),
    operationModeCache: new Map(),
    parsedFiles: new Map(),
    unverified: [],
  };
}

/** The context for the statements of one file. Only the files of its imports are its own. */
function contextOfFile(context: ResolutionContext): ResolutionContext {
  return { ...context, imports: new ImportTargets() };
}

/** Cache keys distinguish resolutions which skip registry fallbacks for different imported skills. */
function importedSkillsCacheKey(key: string, context: ResolutionContext): string {
  const names = context.importedBeforeInherit;
  if (!names || names.length === 0) return key;
  return '\0imported:' + JSON.stringify(names) + '\0' + key;
}

/** The skills of a file which come from an imported skill file outside the registry. */
function importedSkillNames(
  ast: Program,
  context: ResolutionContext,
  registryPath: string
): string[] {
  const names = new Set(context.importedBeforeInherit ?? []);
  const skills = findSkills(ast)?.content.properties ?? {};
  for (const [name, skill] of Object.entries(skills)) {
    if (!isPlainObject(skill)) continue;
    const known = skill[FILE_VALUES_KEY];
    let file: unknown = isPlainObject(known) ? known[FILE_PATH_KEY] : undefined;
    const content = skill['content'];
    if (typeof file !== 'string' && isTextContent(content)) file = content.loc.file;
    if (typeof file !== 'string' || !file.endsWith('.md')) continue;
    const registry = join(registryPath, '@skills', name);
    if (resolve(dirname(file)) !== resolve(registry)) names.add(name);
  }
  return [...names].sort((left, right) => left.localeCompare(right));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectDependencyPaths(value: unknown, dependencies: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectDependencyPaths(item, dependencies);
    }
    return;
  }

  if (!isRecord(value)) return;

  const loc = value['loc'];
  if (isRecord(loc) && typeof loc['file'] === 'string') {
    const file = loc['file'];
    if (isAbsolute(file)) dependencies.add(file);
  }

  if (typeof value['origin'] === 'string' && isAbsolute(value['origin'])) {
    dependencies.add(value['origin']);
  }

  for (const child of Object.values(value)) {
    collectDependencyPaths(child, dependencies);
  }
}

function addDependencyPaths(dependencies: Set<string>, paths: readonly string[]): void {
  for (const path of paths) {
    dependencies.add(path);
  }
}

interface InheritOptions {
  /** The parent is below the local blocks, so its values win. */
  readonly parentWins?: boolean;
  /** Gets the blocks of the parent before the merge, when its values do not win. */
  readonly onParent?: (blocks: Block[]) => void;
}

/**
 * What a later step can still give to the skills of a file. Only the entry file
 * has every skill argument: a parent or an import can take one from its
 * parameters, or get it from the file which uses it. The skill which a
 * composition takes from a file gets nothing later. After an error the
 * arguments may be incomplete, so that error is the only one to report.
 */
function deferral(
  isEntry: boolean,
  composition: CompositionResolutionContext | undefined,
  errors: readonly ResolveError[]
): Required<
  Pick<NativeSkillOptions, 'deferParams' | 'deferTemplates' | 'deferWarnings' | 'composed'>
> {
  const failed = errors.length > 0;
  const later = failed || !isEntry;
  return {
    deferParams: later,
    deferTemplates: later,
    deferWarnings: !isEntry && composition === undefined,
    composed: !failed && Boolean(composition),
  };
}

const MAX_GIT_LOCK_PAUSE_MS = 1000;
const MAX_WIDENINGS = 3;

/** The lock file which a Git command holds, or left behind, in a checkout. */
function findGitLock(cachePath: string): string | undefined {
  return ['index.lock', 'info/sparse-checkout.lock']
    .map((name) => join(cachePath, '.git', name))
    .find((path) => existsSync(path));
}

/** Whether Git failed because of the lock file of another command, not because of missing access. */
function isLockedByOther(cachePath: string, error: unknown): boolean {
  if (!isGitLockError(error)) return false;
  return /File exists/.test(String(error)) || findGitLock(cachePath) !== undefined;
}

/**
 * In the Git data of a checkout while a run changes its files. It lists the folders which were
 * complete before, and stays when the change does not get to its end.
 */
const changeMarker = (cachePath: string): string => join(cachePath, '.git', 'prs-changing');

/**
 * Whether an import is a `.prs` file at the root. It is there since the clone, and no change of
 * the folders writes it. With a folder of the same name the import can use files of that one.
 */
function isRootFile(cachePath: string, path: string): boolean {
  if (path === '' || path.includes('/')) return false;
  const file = join(cachePath, path.endsWith('.prs') ? path : `${path}.prs`);
  return (
    mayLookAt(file, cachePath) &&
    existsSync(file) &&
    !statSync(join(cachePath, path), { throwIfNoEntry: false })?.isDirectory()
  );
}

const isInFolder = (path: string, folder: string): boolean =>
  folder === '' || `${path}/`.startsWith(`${folder}/`);

/** Whether a file of the folder can be half written. */
function isBeingChanged(cachePath: string, folder: string): boolean {
  if (isRootFile(cachePath, folder)) return false;
  let marker: string;
  try {
    marker = readFileSync(changeMarker(cachePath), 'utf-8');
  } catch {
    return false;
  }
  return !marker.split('\n').some((kept) => kept !== '' && isInFolder(folder, kept));
}

/** A file of a registry whose hash is in the lockfile. */
interface LockedReference {
  readonly repoUrl: string;
  /** The path in the repository */
  readonly path: string;
  readonly version: string;
  readonly hash: string;
  /** Whether the project has a vendor folder with a manifest */
  readonly isVendored: boolean;
}

/** An error about a locked reference. */
function referenceError(error: unknown): ResolveError {
  const message = error instanceof Error ? error.message : String(error);
  return new ResolveError(message, undefined, ErrorCode.LOCKFILE_INTEGRITY);
}

/** Say what to do about a lock file which stays. */
function describeGitLock(cachePath: string, error: unknown): unknown {
  const lockFile = findGitLock(cachePath);
  if (!lockFile) return error;
  return new Error(
    `another Git command keeps this checkout locked. Check that no other Git command runs, then delete this file: ${lockFile}`,
    { cause: error }
  );
}

/**
 * Resolver for PromptScript files with inheritance and import support.
 *
 * Handles:
 * - @inherit: Single inheritance with deep merge
 * - @use: Import declarations
 * - @extend: Block modifications
 *
 * @example
 * ```typescript
 * const resolver = new Resolver({
 *   registryPath: '/path/to/registry',
 *   localPath: '/path/to/project',
 * });
 *
 * const result = await resolver.resolve('./instructions.prs');
 * if (result.ast) {
 *   console.log('Resolved successfully');
 * }
 * ```
 */
export class Resolver {
  /** The repositories of the registry checkouts of this resolver, by folder. */
  private readonly checkouts = new Map<string, string>();
  private readonly loader: FileLoader;
  private readonly cache: Map<string, ResolvedAST>;
  /** The registry imports whose file has an inline `@use`. */
  private readonly composingImports = new Set<string>();
  private readonly cacheEnabled: boolean;
  private readonly logger: Logger;
  private readonly options: ResolverOptions;
  /** Lazy per-repository Git registries (carry per-entry timeout settings). */
  private readonly gitRegistries = new Map<string, GitRegistry>();
  private readonly registryCache: RegistryCache;
  /** The folders of each cached copy which have all their files, and which copy that was. */
  private readonly completeFolders = new Map<
    string,
    { identity: string | undefined; folders: Set<string> }
  >();
  /** The cached copies whose Git lock stayed too long, so no import waits for it again. */
  private readonly abandonedLocks = new Set<string>();
  private readonly cacheDir: string;
  private readonly origins: OriginRecord;
  private readonly withoutGit: boolean;
  /** The repositories which `verifyReferenceHashes` read without Git. */
  private readonly unverifiedReferences = new Set<string>();
  /** The repositories which were read without Git for a cached result. */
  private readonly reusable = new WeakMap<ResolvedAST, ReusableWork>();
  /** How often `invalidate` or `clearCache` was called. */
  private changes = 0;

  constructor(options: ResolverOptions) {
    this.withoutGit = isWithoutGit(options);
    this.options = this.withoutGit ? { ...options, readOnly: true } : options;
    this.loader = new FileLoader(options);
    this.cache = new Map();
    this.cacheEnabled = options.cache !== false;
    this.logger = withShownPlaces(options.logger ?? noopLogger, () => this.origins);
    const defaultCacheDir = join(
      process.env['HOME'] ?? process.env['USERPROFILE'] ?? '/tmp',
      '.promptscript',
      'cache'
    );
    this.cacheDir = resolve(options.cacheDir ?? defaultCacheDir);
    this.registryCache = new RegistryCache(options.cacheDir ?? defaultCacheDir);
    this.origins = new OriginRecord({
      projectRoot: this.loader.getProjectRoot(),
      registries: options.registries,
      registryDirectory: resolve(options.registryPath),
      registryRepository: options.registryRepository,
      fetchedDirectories: [
        options.cacheDir ?? defaultCacheDir,
        ...(options.vendorDir ? [options.vendorDir] : []),
      ].map((directory) => resolve(directory)),
    });
  }

  /**
   * Get (or lazily create) the Git registry for a repository URL.
   *
   * Per-repository instances carry the `timeout` from the matching
   * registries config entry, so large monorepo registries can raise the
   * clone timeout per entry (see issue #455). Falls back to
   * PROMPTSCRIPT_GIT_TIMEOUT / the 60s default inside GitRegistry.
   */
  private getGitRegistry(repoUrl: string): GitRegistry {
    this.assertMayStartGit(`for ${redactRepoUrl(repoUrl)}`);
    const cached = this.gitRegistries.get(repoUrl);
    if (cached) {
      return cached;
    }
    const entry = this.options.registries
      ? findRegistryEntry(repoUrl, this.options.registries)
      : undefined;
    const registry = new GitRegistry({
      url: repoUrl,
      ...(entry?.timeout !== undefined ? { timeout: entry.timeout } : {}),
    });
    this.gitRegistries.set(repoUrl, registry);
    return registry;
  }

  /**
   * Clone a registry repository into its cache path. Uses the per-entry
   * Git registry (so the configured timeout applies) and the fallback URL
   * from the lockfile or the registries config.
   *
   * @param needsFiles - Whether a copy of another command must have the files of the import. The
   *   first clone takes a copy without them, which is widened later.
   */
  private async cloneRegistryIntoCache(
    repoUrl: string,
    version: string,
    source: {
      tag: string | undefined;
      sparseCone: string | undefined;
      lockEntry: Lockfile['dependencies'][string] | undefined;
      commit: string | null;
      /** The folder whose files the import needs, empty for all */
      importedFolder: string;
    },
    needsFiles = false
  ): Promise<void> {
    const { tag, sparseCone, lockEntry, commit, importedFolder } = source;
    const cachePath = this.registryCache.getCachePath(repoUrl, version);
    const gitRegistry = this.getGitRegistry(repoUrl);
    const fallbackRepoUrl =
      lockEntry?.gitUrl ??
      (this.options.registries ? findFallbackUrl(repoUrl, this.options.registries) : undefined);
    const isUsable = async (folder: string): Promise<boolean> =>
      (await isRegistryCheckout(folder)) &&
      !existsSync(changeMarker(folder)) &&
      (!needsFiles || (await this.hasImportedFiles(folder, importedFolder))) &&
      (!commit || (await this.isCacheAtCommit(folder, commit)));
    const build = async (folder: string): Promise<void> => {
      // A lockfile holds the name which was found, so only an import without one is a range
      const ref =
        !lockEntry && tag && isSemverRange(tag)
          ? await gitRegistry.findVersion(tag, repoUrl, fallbackRepoUrl)
          : tag;
      await gitRegistry.cloneAtTag(repoUrl, ref, folder, fallbackRepoUrl, sparseCone);
      if (commit) {
        this.logger.verbose(`Checking out locked commit: ${commit}`);
        await gitRegistry.checkoutCommit(folder, commit);
      }
      await writeRegistryMeta(
        folder,
        commit ?? lockEntry?.commit ?? (await readCheckedOutCommit(folder)) ?? 'unknown'
      );
      if (existsSync(cachePath)) {
        // An import of a file at the root has no folder
        const used = [...(this.completeFolders.get(cachePath)?.folders ?? [])].filter((path) =>
          statSync(join(cachePath, path), { throwIfNoEntry: false })?.isDirectory()
        );
        await gitRegistry.copySparsePaths(cachePath, folder, used);
      }
      if (commit) await this.verifyCacheCommit(folder, commit);
      assertCheckoutLock(cachePath);
    };
    await withCheckoutLock(cachePath, this.lockTimeout(repoUrl), async () => {
      // Another command can have cloned it while this one waited
      if (await isUsable(cachePath)) return;
      await replaceFolder(cachePath, build, isUsable);
      this.completeFolders.delete(cachePath);
    });
    this.abandonedLocks.delete(cachePath);
  }

  /**
   * Verify that a cached registry checkout matches a locked commit.
   * Cache clones may be partial (sparse cones), so partial-clone metadata
   * and missing out-of-cone files are allowed.
   */
  private async verifyCacheCommit(cachePath: string, commit: string): Promise<void> {
    this.assertMayStartGit('to verify a commit');
    await verifyGitRepositoryCheckout(cachePath, '.git', commit, new Set([CACHE_METADATA_FILE]), {
      allowPartial: true,
    });
  }

  private async isCacheAtCommit(cachePath: string, commit: string): Promise<boolean> {
    if (this.withoutGit) {
      return (await readRecordedCommit(cachePath))?.toLowerCase() === commit.toLowerCase();
    }
    try {
      await this.verifyCacheCommit(cachePath, commit);
      return true;
    } catch {
      return false;
    }
  }

  /** Whether the cached copy has the files an import reads. A folder without Git data does not. */
  private async hasImportedFiles(cachePath: string, folder: string): Promise<boolean> {
    // Outside of the try, which hides an error
    this.assertMayStartGit('to list files');
    const identity = await folderIdentity(cachePath);
    const known = this.completeFolders.get(cachePath);
    // Another command can have replaced the copy with one which has other folders
    const complete = known && known.identity === identity ? known.folders : new Set<string>();
    if ([...complete].some((parent) => isInFolder(folder, parent))) return true;
    try {
      if (!(await hasFilesOfFolder(cachePath, folder))) return false;
      // After the look, because a change which began during it can have written half of a file
      if (isBeingChanged(cachePath, folder)) return false;
      this.completeFolders.set(cachePath, { identity, folders: complete.add(folder) });
      return true;
    } catch (error) {
      this.logger.debug(`Cannot list the files of ${cachePath}: ${String(error)}`);
      return false;
    }
  }

  /** Like `hasImportedFiles`, but wait for another command which is writing them. */
  private async canReadFiles(repoUrl: string, cachePath: string, folder: string): Promise<boolean> {
    if (this.withoutGit) {
      if (isBeingChanged(cachePath, folder)) {
        throw new Error(`Another command changes the cached copy of ${redactRepoUrl(repoUrl)}.`);
      }
      // Only Git knows all files of the folder, so this finds no copy which has a part of them
      return isRootFile(cachePath, folder) || existsSync(join(cachePath, folder));
    }
    if (await this.hasImportedFiles(cachePath, folder)) return true;
    if (!isBeingChanged(cachePath, folder)) return false;
    await waitForCheckout(cachePath, this.lockTimeout(repoUrl));
    return this.hasImportedFiles(cachePath, folder);
  }

  /**
   * A cached partial clone only materializes its sparse cone. When an import needs a path
   * outside that cone (e.g. a second import from the same repository), widen the cone so the
   * missing blobs are fetched. Root imports need the full tree, so disable sparse mode entirely.
   */
  private async widenSparseCheckout(
    repoUrl: string,
    cachePath: string,
    imported: { subPath: string; resolvedFullPath: string; folder: string },
    isComplete: boolean
  ): Promise<void> {
    const gitRegistry = this.getGitRegistry(repoUrl);
    if (!(await gitRegistry.isSparseCheckout(cachePath))) return;
    const { subPath, resolvedFullPath, folder } = imported;
    const isRoot = subPath === '';
    const directory = join(cachePath, subPath);
    const linked =
      !isRoot &&
      ((await hasAbsentTarget(resolvedFullPath, cachePath)) ||
        (await hasAbsentTarget(directory, cachePath)));
    if (isRoot || linked || (!isComplete && folder === '')) {
      this.logger.verbose(`Materializing full checkout: ${redactRepoUrl(repoUrl)}`);
      await this.changeCheckout(repoUrl, cachePath, [], () =>
        gitRegistry.disableSparseCheckout(cachePath)
      );
    } else if (!isComplete || (!existsSync(resolvedFullPath) && !existsSync(directory))) {
      this.logger.verbose(`Widening sparse checkout for ${redactRepoUrl(repoUrl)}: ${subPath}`);
      // Cone mode accepts directories only, and always has the files at the root
      const isRootFile = folder === subPath && subPath.endsWith('.prs');
      await this.changeCheckout(repoUrl, cachePath, isComplete ? [] : [folder], () =>
        gitRegistry.addSparsePaths(cachePath, isRootFile ? [] : [folder])
      );
    }
  }

  /**
   * Fetch the files which an import needs and the cached copy does not have.
   */
  private async completeCachedCopy(
    repoUrl: string,
    cachePath: string,
    imported: { subPath: string; resolvedFullPath: string; folder: string },
    clone: () => Promise<void>
  ): Promise<void> {
    let isComplete = await this.canReadFiles(repoUrl, cachePath, imported.folder);
    // An older version takes no lock, and can undo what this command adds, so add it again
    const rounds = isBeingChanged(cachePath, imported.folder) ? 0 : MAX_WIDENINGS;
    for (let round = 0; round < rounds; round++) {
      await this.widenWhenUnlocked(repoUrl, cachePath, imported, isComplete);
      if (isComplete) return;
      isComplete = await this.hasImportedFiles(cachePath, imported.folder);
      if (isComplete) return;
    }
    // A file can also be missing for another reason, and then Git does not bring it back
    this.logger.verbose(`Registry cache lacks files of ${imported.subPath}. Re-cloning.`);
    await clone();
  }

  /** Widen the sparse checkout. While another command changes it, wait and look again. */
  private async widenWhenUnlocked(
    repoUrl: string,
    cachePath: string,
    imported: { subPath: string; resolvedFullPath: string; folder: string },
    wasComplete: boolean
  ): Promise<void> {
    let isComplete: boolean | undefined = wasComplete;
    await this.runWhenUnlocked(repoUrl, cachePath, async () => {
      isComplete ??= await this.hasImportedFiles(cachePath, imported.folder);
      try {
        await this.widenSparseCheckout(repoUrl, cachePath, imported, isComplete);
      } catch (error) {
        isComplete = undefined;
        throw error;
      }
    });
  }

  /** How long a command waits for another one, which is as long as that one can fetch. */
  private lockTimeout(repoUrl: string): number {
    return normalizeGitTimeout(findRegistryEntry(repoUrl, this.options.registries ?? {})?.timeout);
  }

  /**
   * Change the files of a cached copy in place while no other command does.
   *
   * @param missing - Folders which the change adds. When another command has added all of them
   *   meanwhile, nothing is changed.
   */
  private async changeCheckout(
    repoUrl: string,
    cachePath: string,
    missing: readonly string[],
    change: () => Promise<void>
  ): Promise<void> {
    await withCheckoutLock(cachePath, this.lockTimeout(repoUrl), async () => {
      const found = await Promise.all(
        missing.map((folder) => this.hasImportedFiles(cachePath, folder))
      );
      if (missing.length > 0 && found.every(Boolean)) return;
      const gitRegistry = this.getGitRegistry(repoUrl);
      // Another command has fetched all files
      if (!(await gitRegistry.isSparseCheckout(cachePath))) return;
      const marker = changeMarker(cachePath);
      // A change which did not get to its end. Only a new clone makes its folders usable again.
      const isMarked = existsSync(marker);
      if (!isMarked) {
        const kept = await gitRegistry.listSparsePaths(cachePath);
        writeFileSync(marker, `${kept.join('\n')}\n`);
      }
      try {
        await change();
      } catch (error) {
        // After any other error a file can be half written
        if (!isMarked && isGitLockError(error)) rmSync(marker, { force: true });
        throw error;
      }
      // The marker can be the one of a command which has taken over
      if (!isMarked && !hasLostCheckout(cachePath)) rmSync(marker, { force: true });
    });
  }

  /** Change a sparse checkout. While Git keeps it locked for another command, try again. */
  private async runWhenUnlocked(
    repoUrl: string,
    cachePath: string,
    change: () => Promise<void>
  ): Promise<void> {
    const wait = this.lockTimeout(repoUrl);
    const lastChange = (): number | undefined =>
      statSync(join(cachePath, '.git', 'info', 'sparse-checkout'), { throwIfNoEntry: false })
        ?.mtimeMs;
    let seenChange = lastChange();
    let deadline = Date.now() + wait;
    for (let pause = 100; ; pause = Math.min(pause * 2, MAX_GIT_LOCK_PAUSE_MS)) {
      try {
        await change();
        return;
      } catch (error) {
        if (lastChange() !== seenChange) {
          seenChange = lastChange();
          deadline = Date.now() + wait;
        }
        // The command which has taken over can keep the checkout locked for Git too
        const reason = error instanceof CheckoutTakenOverError ? error.cause : error;
        if (!isLockedByOther(cachePath, reason)) throw error;
        if (this.abandonedLocks.has(cachePath) || Date.now() > deadline) {
          this.abandonedLocks.add(cachePath);
          throw describeGitLock(cachePath, error);
        }
        this.logger.debug(`Another command changes ${cachePath}, waiting ${pause} ms`);
        await delay(pause);
      }
    }
  }

  /**
   * The cache folder that holds the file in a checkout of the locked commit.
   * Every URL of a repository has its own folder, and some can be stale.
   */
  private async cacheFolderAt(
    cachePaths: readonly string[],
    relativePath: string,
    commit: string | undefined
  ): Promise<string | undefined> {
    if (!commit) return undefined;
    for (const cachePath of cachePaths) {
      const path = join(cachePath, relativePath);
      if (!mayLookAt(path, cachePath) || !existsSync(path)) continue;
      // Else a checkout of another commit, or a changed one
      if (await this.isCacheAtCommit(cachePath, commit)) return cachePath;
    }
    return undefined;
  }

  /**
   * Resolve a PromptScript file and all its dependencies.
   *
   * @param entryPath - Path to the entry file
   * @returns Resolved AST with sources and errors
   * @throws CircularDependencyError if a circular dependency is detected
   */
  async resolve(
    entryPath: string,
    compositionContext?: CompositionResolutionContext
  ): Promise<ResolvedAST> {
    const context = createResolutionContext(this.changes);
    const result = await withSkillFileWarnings(() =>
      this.withoutGit
        ? this.resolveForEditor(entryPath, context, compositionContext)
        : this.resolveWithContext(entryPath, context, compositionContext)
    );
    // The result object is the cached one, so a cache hit returns the same object
    result.origins = this.origins;
    if (this.withoutGit) {
      result.unverified = Object.freeze([
        ...new Set([...context.unverified, ...this.unverifiedReferences]),
      ]);
    }
    return result;
  }

  /** Resolve with the limits of an editor. An error is in the result, so the list is there too. */
  private async resolveForEditor(
    entryPath: string,
    context: ResolutionContext,
    compositionContext?: CompositionResolutionContext
  ): Promise<ResolvedAST> {
    try {
      this.assertEditorRegistry();
      return await runWithEditorLimits(() =>
        this.resolveWithContext(entryPath, context, compositionContext)
      );
    } catch (error) {
      // A call which stopped in the middle can leave results which are not complete
      this.cache.clear();
      const message = error instanceof Error ? error.message : String(error);
      return {
        ast: null,
        canonicalAst: null,
        sources: [],
        errors: [error instanceof ResolveError ? error : wrapResolveError(error, message)],
        provenance: emptyProvenance(this.entryFile(entryPath)),
      };
    }
  }

  /** The path of an entry file, or its text when it has no place, such as one out of its registry. */
  private entryFile(entryPath: string): string {
    try {
      return this.loader.toAbsolutePath(entryPath);
    } catch {
      return entryPath;
    }
  }

  /** The config of a project names the registry folder, so it can be any folder of the disk. */
  private assertEditorRegistry(): void {
    if (!this.withoutGit) return;
    const { registryPath, registryRepository, referenceRoots = {} } = this.options;
    const copies = [
      this.cacheDir,
      ...(registryRepository ? [registryRepository.directory] : []),
      ...Object.values(referenceRoots).flat(),
    ];
    if (isEditorRegistry(registryPath, this.loader.getProjectRoot(), copies)) return;
    throw new ResolveError(
      `The registry folder is outside of the project, so an editor does not read it: ${registryPath}`
    );
  }

  /** Keep what a result read and took. The list of the result can be changed by a caller. */
  private keepWork(
    result: ResolvedAST,
    context: ResolutionContext,
    firstUnverified: number,
    cost: ResolvedCost
  ): void {
    if (!this.withoutGit) return;
    this.reusable.set(result, { unverified: context.unverified.slice(firstUnverified), cost });
  }

  /** Tell and count again what a stored result took. */
  private noteReuse(result: ResolvedAST, context: ResolutionContext): void {
    const work = this.reusable.get(result);
    if (!work) return;
    context.unverified.push(...work.unverified);
    countReusedFile(context.resolving.size, work.cost);
  }

  /** Tell the results that nobody compares the files of a repository with their commit. */
  private noteUnverified(context: ResolutionContext, repoUrl: string | undefined): void {
    if (this.withoutGit && repoUrl) context.unverified.push(redactRepoUrl(repoUrl));
  }

  /** Skills of the default registry are read without an import. */
  private noteDefaultRegistry(
    context: ResolutionContext,
    { dependencies = [] }: ResolvedAST
  ): void {
    if (!this.withoutGit) return;
    // A refused link is not followed, also not to look whether it has a target
    const isRead = (path: string): boolean => this.loader.mayRead(path) && existsSync(path);
    const read = dependencies.filter((path) => isAbsolute(path) && isRead(path));
    for (const path of read) this.noteUnverified(context, this.unverifiedOrigin(path));
  }

  /** The repository of the default registry which holds a file. */
  private unverifiedOrigin(path: string): string | undefined {
    const origin = this.defaultRegistryOrigin(path);
    if (origin) return origin.repoUrl;
    const { registryRepository: registry } = this.options;
    return registry && path && isWithin(registry.directory, path) ? registry.urls[0] : undefined;
  }

  /** Every way to Git in this class goes through here. */
  private assertMayStartGit(purpose: string): void {
    if (this.withoutGit) throw new Error(`This resolver may not start Git ${purpose}.`);
  }

  /** The checkout of the default Git registry which holds a file. */
  private defaultRegistryOrigin(path: string): { repoUrl: string; root: string } | undefined {
    for (const [repoUrl, roots] of Object.entries(this.options.referenceRoots ?? {})) {
      const root = roots.find((candidate) => path && isInsideCachePath(path, candidate));
      if (root) return { repoUrl, root };
    }
    return undefined;
  }

  /** Fetch the folders of skill references which the sparse checkouts left out. */
  private async checkOutReferences(blocks: CanonicalProgram['blocks']): Promise<void> {
    for (const [root, folders] of missingReferenceFolders(blocks, this.checkouts.keys())) {
      const repoUrl = this.checkouts.get(root)!;
      if (await this.getGitRegistry(repoUrl).isSparseCheckout(root)) {
        await this.addReferenceFolders(repoUrl, root, [...folders]);
      }
    }
  }

  /** Add folders to a sparse checkout, again when another command undoes it at the same time. */
  private async addReferenceFolders(
    repoUrl: string,
    cachePath: string,
    folders: readonly string[]
  ): Promise<void> {
    for (let round = 0; round < MAX_WIDENINGS; round++) {
      await this.runWhenUnlocked(repoUrl, cachePath, () =>
        this.changeCheckout(repoUrl, cachePath, folders, () =>
          this.getGitRegistry(repoUrl).addSparsePaths(cachePath, folders)
        )
      );
      const complete = await Promise.all(
        folders.map((folder) => this.hasImportedFiles(cachePath, folder))
      );
      if (complete.every(Boolean)) return;
    }
    this.logger.verbose(
      `Registry cache of ${redactRepoUrl(repoUrl)} still lacks files of ${folders.join(', ')} after ${MAX_WIDENINGS} attempts.`
    );
  }

  private cacheFor(context: ResolutionContext): Map<string, ResolvedAST> {
    return context.filled.isExceeded || !this.isCurrent(context) ? context.limited : this.cache;
  }

  /** Whether no file changed since the resolution began. Else it can have read an old one. */
  private isCurrent(context: ResolutionContext): boolean {
    return context.changes === this.changes;
  }

  private async resolveWithContext(
    entryPath: string,
    context: ResolutionContext,
    compositionContext?: CompositionResolutionContext,
    viaInherit = false
  ): Promise<ResolvedAST> {
    const absPath = this.loader.toAbsolutePath(entryPath);

    // Check for circular dependency
    if (context.resolving.has(absPath)) {
      this.logger.debug(`Circular dependency detected: ${absPath}`);
      throw new CircularDependencyError([...context.resolving, absPath]);
    }

    // The entry file also adds skills found on disk, so it has its own cache entry.
    const isEntry = context.resolving.size === 0;
    let cacheKey = absPath;
    if (isEntry) {
      cacheKey = `${ENTRY_CACHE_PREFIX}${absPath}`;
    } else if (viaInherit) {
      cacheKey = `${INHERIT_CACHE_PREFIX}${absPath}`;
    }

    cacheKey = importedSkillsCacheKey(cacheKey, context);

    // Check cache
    const cached = context.limited.get(cacheKey) ?? this.cache.get(cacheKey);
    if (!compositionContext && this.cacheEnabled && cached) {
      this.logger.debug(`Cache hit: ${absPath}`);
      this.noteReuse(cached, context);
      return this.keepingWarnings(() => Promise.resolve(cached));
    }

    const firstUnverified = context.unverified.length;
    const firstRead = editorReads().length;
    this.noteUnverified(context, this.unverifiedOrigin(absPath));
    const costOf = countResolvedFile(context.resolving.size);
    context.resolving.add(absPath);
    this.logger.verbose(`Parsing ${absPath}`);

    try {
      const result = await this.keepingWarnings(() =>
        this.doResolve(absPath, contextOfFile(context), compositionContext, isEntry, viaInherit)
      );
      checkEditorTime();
      this.noteDefaultRegistry(context, result);
      this.keepWork(result, context, firstUnverified, costOf());

      if (!compositionContext && this.cacheEnabled) {
        this.logger.debug(`Cache store: ${absPath}`);
        this.cacheFor(context).set(cacheKey, result);
      }

      return result;
    } catch (error) {
      // A skill can be read and then have an error, and then there is no list of files
      for (const path of editorReads().slice(firstRead)) {
        this.noteUnverified(context, this.unverifiedOrigin(path));
      }
      throw error;
    } finally {
      context.resolving.delete(absPath);
    }
  }

  /** A cached result does not read its skill files again, so it keeps their warnings. */
  private keepingWarnings(step: () => Promise<ResolvedAST>): Promise<ResolvedAST> {
    return keepingSkillFileWarnings(this.logger, step, ({ provenance }) => provenance);
  }

  /** Where a file reads its native skills, commands and agents from, and how. */
  private nativeDiscovery(absPath: string, isEntry: boolean, viaInherit: boolean): NativeDiscovery {
    // Preserve the parent fallback for custom local paths.
    // An inherited project reads its native skills, commands and agents from
    // its own .promptscript directory, like it does when it compiles alone.
    // Only for @inherit: a @use of the same file keeps this project's sources.
    const inheritedLocalPath = viaInherit ? this.inheritedLocalPath(absPath) : undefined;
    const localDiscoveryPath = inheritedLocalPath ?? this.loader.getLocalPath();
    const configuredProjectRoot = inheritedLocalPath
      ? dirname(inheritedLocalPath)
      : (this.options.skills?.projectRoot ?? this.options.projectRoot);
    const projectRoot =
      configuredProjectRoot ??
      (basename(this.loader.getLocalPath()) === '.promptscript'
        ? this.loader.getProjectRoot()
        : undefined);
    const discoveryOptions = {
      ...this.options.skills,
      ...(projectRoot ? { projectRoot } : {}),
      registryProjectRoot: this.loader.getProjectRoot(),
      logger: this.logger,
    };
    const skillDiscoveryOptions =
      isEntry || inheritedLocalPath
        ? discoveryOptions
        : { ...discoveryOptions, discoverUndeclared: false };
    return { inheritedLocalPath, localDiscoveryPath, discoveryOptions, skillDiscoveryOptions };
  }

  /** Tells the files of the project which has these native skills from the files of others. */
  private skillOwners({ localDiscoveryPath, discoveryOptions }: NativeDiscovery): SkillOwners {
    const { referenceRoots } = this.options;
    const vendorDir = this.openVendorDir();
    return new SkillOwners({
      projectRoot: resolve(discoveryOptions.projectRoot ?? this.loader.getProjectRoot()),
      localPath: resolve(localDiscoveryPath),
      registryPath: resolve(this.loader.getRegistryPath()),
      cacheDir: this.cacheDir,
      ...(vendorDir ? { vendorDir: resolve(vendorDir) } : {}),
      referenceRoots: Object.values(referenceRoots ?? {})
        .flat()
        .map((root) => resolve(root)),
    });
  }

  /** The blocks with only the seals which the file must not change. */
  private withSealsOfOthers(blocks: readonly Block[], absPath: string): Block[] {
    const owners = this.skillOwners(this.nativeDiscovery(absPath, false, false));
    return withForeignSeals(blocks, (file) => owners.isSealOfOther(file, absPath));
  }

  /**
   * An @extend runs before the discovery of the skills on disk, so this declares the ones
   * it targets.
   */
  private async extendedSkillDeclarer(
    ast: Program,
    absPath: string,
    localPath: string,
    options: NativeSkillOptions
  ): Promise<SkillDeclarer> {
    const folders = ast.extends.some((extension) => extension.targetPath.includes('skills'))
      ? await findSkillExtensionTargets(absPath, localPath, options)
      : undefined;
    return createSkillDeclarer(folders, absPath, this.logger);
  }

  /** The entry file with the files of its references. */
  private async withReferences(
    ast: Program,
    errors: ResolveError[],
    dependencies: Set<string>
  ): Promise<Program> {
    if (this.checkouts.size > 0) await this.checkOutReferences(normalizeProgram(ast).blocks);
    if (errors.length > 0) return ast;
    const copied = await withReferencedFiles(ast, this.loader.getProjectRoot(), this.logger);
    errors.push(...copied.errors);
    addDependencyPaths(dependencies, copied.files);
    return copied.ast;
  }

  /**
   * Perform the actual resolution.
   */
  private async doResolve(
    absPath: string,
    context: ResolutionContext,
    compositionContext?: CompositionResolutionContext,
    isEntry = true,
    viaInherit = false
  ): Promise<ResolvedAST> {
    const sources: string[] = [absPath];
    const dependencies = new Set<string>([absPath]);
    const errors: ResolveError[] = [];
    const provenanceEvents: ProvenanceEvent[] = [];
    const history = new ProvenanceHistory(provenanceEvents);

    // Load and parse file
    const parseData = await this.parseOnce(absPath, sources, dependencies, errors, context);
    if (!parseData.ast) {
      return {
        ast: null,
        canonicalAst: null,
        sources,
        dependencies: [...dependencies],
        errors,
        imports: context.imports,
        provenance: emptyProvenance(absPath),
      };
    }

    const discovery = this.nativeDiscovery(absPath, isEntry, viaInherit);
    const { inheritedLocalPath, localDiscoveryPath, discoveryOptions, skillDiscoveryOptions } =
      discovery;
    const declareFound = await this.extendedSkillDeclarer(
      parseData.ast,
      absPath,
      localDiscoveryPath,
      skillDiscoveryOptions
    );

    const imports: StatementImports = {
      sources,
      dependencies,
      errors,
      history,
      provenanceEvents,
      compositionContext,
      declareFound,
    };
    let ast = await this.resolveStatements(parseData.ast, absPath, context, imports);

    // Resolve guard requires dependencies
    ast = resolveGuardRequires(ast, {
      maxDepth: this.options.guardRequiresDepth ?? 3,
    });

    ast = recordSeals(ast, absPath);
    const isReadAgain = !isEntry && inheritedLocalPath === undefined;

    // Resolve native skill files (replace @skills content with SKILL.md files if available)
    ast = await resolveNativeSkills(
      ast,
      this.loader.getRegistryPath(),
      absPath,
      localDiscoveryPath,
      {
        ...skillDiscoveryOptions,
        ...deferral(isEntry, compositionContext, errors),
        // An inherited project has its own SKILL.md files, which the entry does not read
        deferSealErrors: errors.length > 0 || isReadAgain,
        isReadAgain,
        importedBeforeInherit: context.importedBeforeInherit,
        filled: context.filled,
        owners: this.skillOwners(discovery),
      }
    );

    history.followNativeSkills(ast.blocks);
    if (isEntry) errors.push(...findPhaseTargetErrors(ast));
    // Nothing changes the references of the entry file further, so their files are known
    if (isEntry) ast = await this.withReferences(ast, errors, dependencies);

    // Auto-discover command files from local and universal directories
    ast = await resolveNativeCommands(ast, absPath, localDiscoveryPath, discoveryOptions);

    // Auto-discover agent files from local and universal directories
    ast = await resolveNativeAgents(ast, absPath, localDiscoveryPath, discoveryOptions);

    for (const directory of ['skills', 'commands', 'agents', 'shared'] as const) {
      dependencies.add(resolve(localDiscoveryPath, directory));
    }
    dependencies.add(resolve(this.loader.getRegistryPath(), '@skills'));
    dependencies.add(resolve(this.loader.getProjectRoot(), '.promptscript', 'scripts'));
    if (discoveryOptions.universalDir) {
      const universalBase = inheritedLocalPath
        ? dirname(inheritedLocalPath)
        : this.loader.getProjectRoot();
      // Discovery reads the real directory, so track a symlinked one under both paths.
      const universalBases = new Set([
        universalBase,
        await realpath(universalBase).catch(() => universalBase),
      ]);
      for (const base of universalBases) {
        for (const directory of ['skills', 'commands', 'agents'] as const) {
          dependencies.add(resolve(base, discoveryOptions.universalDir, directory));
        }
      }
    }

    ast = withoutReservedKeys(ast, isEntry);
    collectDependencyPaths(ast, dependencies);
    // Nothing merges the entry file further, so its skills do not need the content keys
    if (isEntry) ast = withoutContentKeys(ast);
    this.logger.debug(`Resolved ${sources.length} source file(s)`);
    return {
      ast,
      canonicalAst: normalizeProgram(ast),
      sources: [...new Set(sources)],
      ...history.collect(ast, absPath, imports.orderedFile),
      dependencies: [...dependencies],
      errors,
      imports: context.imports,
    };
  }

  /**
   * Resolve the statements of a parsed file: `@inherit`, `@use`, `@extend` and `@override`.
   * Local files and registry files both go through here.
   */
  private async resolveStatements(
    parsed: Program,
    absPath: string,
    context: ResolutionContext,
    imports: StatementImports
  ): Promise<Program> {
    const { sources, dependencies, errors, history, provenanceEvents } = imports;
    const { compositionContext, declareFound } = imports;
    let ast = parsed;
    const sequentialOperations = await this.usesSequentialOperationsAfterComposition(
      ast,
      absPath,
      context
    );
    ast = normalizeBlockAliases(ast, {
      preserveDeclarationOrder: sequentialOperations,
    });
    ast = ensureAgentProvenance(ast, absPath);
    this.logger.debug(`AST node count: ${this.countNodes(ast)}`);

    const localBlocks = ast.blocks;
    const writtenBlocks = normalizeProgram(ast).blocks;
    let parentBlocks: Block[] = [];
    if (sequentialOperations) {
      imports.orderedFile = absPath;
      ast = await this.resolveSequentialOperations(
        ast,
        absPath,
        sources,
        dependencies,
        errors,
        context,
        history,
        provenanceEvents,
        compositionContext,
        declareFound
      );
    } else {
      // Preserve legacy phase ordering through syntax 1.5.x.
      ast = await this.resolveInherit(
        ast,
        absPath,
        sources,
        dependencies,
        errors,
        context,
        history,
        { onParent: (blocks) => (parentBlocks = blocks) }
      );
      history.followBlocks({ before: parentBlocks, after: ast.blocks });
      ast = await this.resolveImports(
        ast,
        absPath,
        sources,
        dependencies,
        errors,
        context,
        history
      );
    }

    // Legacy phase order resolves inline composition after top-level imports.
    if (!sequentialOperations) {
      history.declare(writtenBlocks, ast.blocks);
      const skillNames = inlineUseSkillNames(localBlocks, this.logger);
      const sealed = inheritedSkills(parentBlocks, localBlocks, ast.blocks);
      ast = await this.resolveComposition(
        ast,
        absPath,
        sources,
        dependencies,
        errors,
        context,
        provenanceEvents,
        { ...compositionContext, skillNames }
      );
      errors.push(...findSkillMergeErrors(sealed, ast.blocks, localBlocks));
    }

    if (!sequentialOperations) {
      ast = await this.applyExtensions(ast, absPath, context, imports);
    }

    return ast;
  }

  /** The `@extend` statements of a file up to syntax 1.5.x, applied after its imports. */
  private async applyExtensions(
    ast: Program,
    absPath: string,
    context: ResolutionContext,
    imports: StatementImports
  ): Promise<Program> {
    const { declareFound, history, provenanceEvents } = imports;
    if (ast.extends.length > 0) {
      this.logger.debug(`Applying ${ast.extends.length} extension(s)`);
    }
    let extended: Program = { ...ast, syntaxFeatures: getSyntaxFeatureUsages(ast) };
    for (const written of ast.extends) {
      checkEditorTime();
      const { blocks: blocksBefore } = extended;
      const declared = declareFound.declare(
        extended.blocks,
        written,
        effectiveCompositionPath(extended.blocks, written.targetPath)
      );
      extended = { ...extended, blocks: declared.blocks };
      if (!declared.extension) continue;
      const targetPath = effectiveCompositionPath(extended.blocks, declared.extension.targetPath);
      const { extension, addUses, skillNames } = splitSkillExtension(
        declared.extension,
        targetPath,
        this.logger
      );
      const { blocks: blocksToExtend } = extended;
      extended = {
        ...extended,
        blocks: applyExtend(extended.blocks, extension, this.logger),
      };
      provenanceEvents.push(
        ...collectExtensionEvents(extension, targetPath, {
          before: blocksToExtend,
          after: extended.blocks,
        })
      );
      extended = await this.composeExtended(addUses(extended), extension, blocksBefore, {
        ...imports,
        absPath,
        context,
        compositionContext: { ...imports.compositionContext, skillNames },
      });
      history.followExtension(
        { before: blocksBefore, after: extended.blocks },
        extension.loc,
        extension.canonicalBody
      );
    }
    return {
      ...extended,
      blocks: extended.blocks.filter((block) => !block.name.startsWith(IMPORT_MARKER_PREFIX)),
      extends: [],
    };
  }

  /**
   * Resolve an import reference of a file. A registry file reaches its own repository
   * with relative paths and with namespaces below the registry root, and others with
   * URLs and the aliases of the project config. A local path would read a file of the
   * project, so there is no such form.
   */
  private resolveRef(ref: PathReference, fromFile: string, context: ResolutionContext): string {
    const target = this.targetOfRef(ref, fromFile, context);
    if (
      target.startsWith(REGISTRY_MARKER_PREFIX) &&
      this.isRegistryFile(fromFile, context) &&
      !context.registryFileImports.has(target)
    ) {
      context.registryFileImports.set(target, ref.loc);
    }
    return target;
  }

  /** Where an import leads. An error about its path has the place of the import. */
  private importPath(
    { path, loc }: InheritDeclaration | UseDeclaration,
    fromFile: string,
    context: ResolutionContext
  ): string {
    try {
      return this.resolveRef(path, fromFile, context);
    } catch (error) {
      throw importPathError(error, shownPlace(loc, this.origins));
    }
  }

  /** A file of the configured registry or of another repository, not of the project. */
  private isRegistryFile(path: string, context: ResolutionContext): boolean {
    return (
      context.registryFiles.has(path) ||
      this.defaultRegistryOrigin(path) !== undefined ||
      registryBoundOf(path, this.loader.getRegistryPath(), this.loader.getProjectRoot()) !==
        undefined
    );
  }

  /** Remember the file of an import, also when it has a syntax error, and the imports in it. */
  private recordImport(
    path: PathReference,
    target: string,
    { canonicalAst, imports: imported }: ResolvedAST,
    { imports }: ResolutionContext
  ): void {
    imports.include(imported);
    const file = imported?.refused ?? target;
    if (canonicalAst) imports.add(path, canonicalAst.loc.file);
    else if (this.loader.mayRead(file) && existsSync(file)) imports.add(path, file);
  }

  /**
   * Load a file, with its unsaved text when an editor has one. The disk is read first, so
   * all checks of the loader decide before, and a missing file stays missing.
   */
  private async loadSource(path: string, context: ResolutionContext): Promise<string> {
    const source = await this.loader.load(path);
    if (!this.options.unsavedText || !this.isProjectSource(path, context)) return source;
    const unsaved = this.options.unsavedText(path);
    if (unsaved === undefined) return source;
    countText(path, unsaved);
    return unsaved;
  }

  /** A `.prs` file of the project itself, not a copy of a registry inside it. */
  private isProjectSource(path: string, context: ResolutionContext): boolean {
    const projectRoot = this.loader.getProjectRoot();
    if (!path.endsWith('.prs') || !isWithin(projectRoot, path)) return false;
    // A link, or other letters on some disks, can give a copy the path of a project file
    const real = realOf(path);
    const { registryRepository, referenceRoots = {} } = this.options;
    const copies = [
      this.cacheDir,
      this.openVendorDir(),
      registryRepository?.directory,
      ...Object.values(referenceRoots).flat(),
    ].filter((folder) => folder !== undefined);
    const registry = realOf(this.loader.getRegistryPath());
    return (
      !this.isRegistryFile(path, context) &&
      !this.isRegistryFile(real, context) &&
      registryBoundOf(real, registry, realOf(projectRoot)) === undefined &&
      !copies.some((folder) => isWithin(folder, path) || isWithin(realOf(folder), real))
    );
  }

  private targetOfRef(ref: PathReference, fromFile: string, context: ResolutionContext): string {
    const origin = context.registryFiles.get(fromFile);
    if (!origin) {
      return this.loader.resolveRef(ref, fromFile);
    }

    const directory = dirname(relative(origin.root, fromFile)).split(sep).join('/');
    if (ref.isRelative) {
      return this.sameRepositoryMarker(origin, directory, ref.raw, ref);
    }

    const target = this.loader.resolveRef(ref, fromFile);
    if (target.startsWith(REGISTRY_MARKER_PREFIX)) {
      return target;
    }
    if (!ref.raw.startsWith('@')) {
      throw new ResolveError(
        `Cannot import '${ref.raw}' from a registry file. ` +
          'Use a relative path, a repository URL or a registry alias of the project config.',
        ref.loc
      );
    }
    // As for a file of the configured registry, `@namespace/path` starts at the registry
    // root and a version suffix is ignored: the file comes from the version at hand.
    const raw = ref.version ? ref.raw.replace(`@${ref.version}`, '') : ref.raw;
    return this.sameRepositoryMarker(origin, this.registryRoot(origin, directory), raw, ref);
  }

  /** The marker of a path below `base` in the repository of a registry file. */
  private sameRepositoryMarker(
    origin: RegistryOrigin,
    base: string,
    path: string,
    ref: PathReference
  ): string {
    const joined = posix.join(base, path).replace(/\/$/, '');
    if (joined === '..' || joined.startsWith('../')) {
      throw new ResolveError(`Import leaves the repository of the file: ${ref.raw}`, ref.loc);
    }
    return buildRegistryMarker(origin.repoUrl, joined === '.' ? '' : joined, origin.version);
  }

  /**
   * The folder of a repository that holds the namespaces of a registry file: the `root`
   * of a project alias of the repository that contains the file, else the repository root.
   */
  private registryRoot(origin: RegistryOrigin, directory: string): string {
    const repository = repositoryKey(origin.repoUrl);
    const roots = Object.values(this.options.registries ?? {}).flatMap((entry) => {
      if (typeof entry === 'string' || !entry.root) return [];
      if (repositoryKey(entry.url) !== repository) return [];
      const root = entry.root
        .split('/')
        .filter((segment) => segment !== '' && segment !== '.')
        .join('/');
      return directory === root || directory.startsWith(`${root}/`) ? [root] : [];
    });
    return roots.reduce((longest, root) => (root.length > longest.length ? root : longest), '');
  }

  /**
   * The path that skill composition uses for an inline import. An import of a registry file
   * from its own repository gets the path of the file in the checkout, never the marker.
   */
  private compositionPath(
    ref: PathReference,
    fromFile: string,
    context: ResolutionContext
  ): string {
    const target = this.resolveRef(ref, fromFile, context);
    const origin = context.registryFiles.get(fromFile);
    const marker = parseRegistryMarker(target);
    if (!marker) return target;
    // The root of a repository has no path, so it gets the name of the repository
    const named = marker.path || posix.basename(repositoryKey(redactRepoUrl(marker.repoUrl)));
    const fileName = /\.(?:prs|md)$/.test(named) ? named : `${named}.prs`;
    // Another repository has no path on disk before it is fetched, and a file of the
    // repository can have the name which a root import gets
    const isOwnFile =
      marker.path !== '' && marker.repoUrl === origin?.repoUrl && marker.version === origin.version;
    if (!isOwnFile) {
      return shownImportPath(marker, fileName, target, context.inlineRegistryImports);
    }
    const path = join(origin.root, fileName);
    context.inlineRegistryImports.set(path, target);
    return path;
  }

  /**
   * Select operation semantics from the complete reachable source graph.
   *
   * A lower-version entry file can compose a source that requires ordered
   * operations. Inspect dependencies before normalizing or resolving the
   * entry file so imports and local declarations use the effective mode.
   */
  private async usesSequentialOperationsAfterComposition(
    ast: Program,
    absPath: string,
    context: ResolutionContext
  ): Promise<boolean> {
    return this.inspectOperationMode(ast, absPath, new Set([absPath]), context);
  }

  private async inspectOperationMode(
    ast: Program,
    absPath: string,
    visited: Set<string>,
    context: ResolutionContext
  ): Promise<boolean> {
    const cachedMode = context.operationModeCache.get(absPath);
    if (cachedMode !== undefined) return cachedMode;

    if (usesSequentialOperations(ast)) {
      context.operationModeCache.set(absPath, true);
      return true;
    }

    const references = importReferences(ast);

    for (const reference of references) {
      let dependencyPath: string;
      try {
        dependencyPath = this.resolveRef(reference, absPath, context);
      } catch {
        // The normal resolution pass reports invalid references.
        continue;
      }
      if (visited.has(dependencyPath)) continue;
      visited.add(dependencyPath);

      let dependencyAst: Program | null;
      const firstUnverified = context.unverified.length;
      try {
        if (dependencyPath.startsWith(REGISTRY_MARKER_PREFIX)) {
          const preflightErrors: ResolveError[] = [];
          const dependency = await this.resolveImportedBy(absPath, context, () =>
            this.importFromRegistry(dependencyPath, preflightErrors, context)
          );
          dependencyAst = dependency.ast;
          context.preflightRegistryImports.set(dependencyPath, {
            importedBeforeInherit: context.importedBeforeInherit,
            type: 'result',
            result:
              preflightErrors.length > 0 && dependency.errors.length === 0
                ? { ...dependency, errors: preflightErrors }
                : dependency,
            unverified: context.unverified.slice(firstUnverified),
          });
        } else {
          // Mode inspection runs before resolution, so watch dependencies are
          // recorded by the real resolve pass rather than this probe.
          dependencyAst = (await this.parseOnce(dependencyPath, [], new Set(), [], context)).ast;
        }
      } catch (error) {
        if (dependencyPath.startsWith(REGISTRY_MARKER_PREFIX)) {
          context.preflightRegistryImports.set(dependencyPath, {
            importedBeforeInherit: context.importedBeforeInherit,
            type: 'error',
            error,
            unverified: context.unverified.slice(firstUnverified),
          });
        }
        continue;
      }
      if (
        dependencyAst &&
        (await this.inspectOperationMode(
          dependencyAst,
          dependencyAst.loc.file || dependencyPath,
          visited,
          context
        ))
      ) {
        context.operationModeCache.set(absPath, true);
        return true;
      }
    }

    context.operationModeCache.set(absPath, false);
    return false;
  }

  /** Resolve with the file which holds the statement as the last one being resolved. */
  private async resolveImportedBy<T>(
    importer: string,
    context: ResolutionContext,
    resolveImport: () => Promise<T>
  ): Promise<T> {
    const added = !context.resolving.has(importer);
    context.resolving.add(importer);
    try {
      return await resolveImport();
    } finally {
      if (added) context.resolving.delete(importer);
    }
  }

  /** Make only the skipped registry inputs available to an override in an inherited file. */
  private async withSuppressedRegistryInputs(
    ast: Program,
    targetPath: string,
    context: ResolutionContext
  ): Promise<Program> {
    const [blockName, skillName, field] = targetPath.split('.');
    if (
      blockName !== 'skills' ||
      !skillName ||
      field !== 'inputs' ||
      context.importedBeforeInherit?.includes(skillName) !== true
    ) {
      return ast;
    }
    const found = findSkills(ast);
    const skill = found?.content.properties[skillName];
    if (!found || !isPlainObject(skill)) return ast;
    const inputs = await suppressedRegistryInputs(
      skillName,
      skill as Record<string, Value>,
      this.loader.getRegistryPath(),
      this.loader.getProjectRoot(),
      this.logger,
      this.options.skills
    );
    if (inputs === undefined) return ast;
    const block: Block = {
      ...found.block,
      content: {
        ...found.content,
        properties: {
          ...found.content.properties,
          [skillName]: { ...skill, inputs } as Record<string, Value>,
        },
      },
    };
    if (block.canonicalBody) {
      block.canonicalBody = reconcileBlockBody(block.canonicalBody, block.content);
    }
    return {
      ...ast,
      blocks: ast.blocks.map((candidate) => (candidate === found.block ? block : candidate)),
    };
  }

  private async resolveSequentialOperations(
    ast: Program,
    absPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext,
    history: ProvenanceHistory,
    provenanceEvents: ProvenanceEvent[],
    compositionContext: CompositionResolutionContext | undefined,
    declareFound: SkillDeclarer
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

    const skillsText = (program: Program): string =>
      JSON.stringify(program.blocks.find((block) => block.name === 'skills')?.content) ?? '';

    const composer = createPhaseComposer(
      (program, skillNames) =>
        this.resolveComposition(
          program,
          absPath,
          sources,
          dependencies,
          errors,
          context,
          provenanceEvents,
          { ...compositionContext, skillNames }
        ),
      errors,
      (blocks) => this.withSealsOfOthers(blocks, absPath)
    );

    for (const operation of operations) {
      checkEditorTime();
      const before = skillsText(result);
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
            sources,
            dependencies,
            errors,
            context,
            history,
            { parentWins: true }
          );
          if (skillsText(result) !== before) declareFound.merged();
          result = await composer.composeAgain(result, blocksBefore);
          break;
        case 'UseOperation':
          result = await this.resolveImports(
            {
              ...result,
              uses: [deepClone(operation.declaration) as unknown as Program['uses'][number]],
            },
            absPath,
            sources,
            dependencies,
            errors,
            context,
            history
          );
          result = { ...result, uses: [] };
          if (skillsText(result) !== before) declareFound.merged();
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
                  block.loc.file,
                  [],
                  fileFieldValues
                ),
          };
          localBlockNames.add(block.name);
          if (block.name === 'skills') declareFound.merged();
          result = await composer.compose(result, inlineUseSkillNames([block], this.logger));
          errors.push(...findSkillMergeErrors(blocksBefore, result.blocks, [block]));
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
          const declared = declareFound.declare(
            result.blocks,
            written,
            effectiveCompositionPath(result.blocks, written.targetPath)
          );
          result = { ...result, blocks: declared.blocks };
          if (!declared.extension) break;
          const { extension, addUses, skillNames } = splitSkillExtension(
            declared.extension,
            effectiveCompositionPath(result.blocks, declared.extension.targetPath),
            this.logger
          );
          try {
            const { blocks: blocksToExtend } = result;
            result = {
              ...result,
              blocks: applyExtend(result.blocks, extension, this.logger),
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
            errors.push(...findSkillMergeErrors(blocksBefore, result.blocks, extension));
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
            const overrideTarget = await this.withSuppressedRegistryInputs(
              result,
              effectiveCompositionPath(result.blocks, override.targetPath),
              context
            );
            const replaced = applyOverride(overrideTarget, override, {
              importMarkerPrefix: IMPORT_MARKER_PREFIX,
              logger: this.logger,
            });
            result = {
              ...replaced,
              blocks: keepSeals(
                result.blocks,
                recordRedefinedSkills(
                  result.blocks,
                  recordOverrideReferenceSources(
                    result.blocks,
                    replaced.blocks,
                    absPath,
                    (file, path) => this.isListedFile(file, path)
                  ),
                  absPath,
                  [],
                  fileFieldValues
                )
              ),
            };
            const [overridden, ...below] = effectiveCompositionPath(
              result.blocks,
              override.targetPath
            ).split('.');
            if (overridden === 'skills') {
              const blocks = recordOverriddenContent(result.blocks, below);
              result = { ...result, blocks: recordOverriddenReferences(blocks, below, absPath) };
            }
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
            errors.push(...findSkillMergeErrors(blocksBefore, result.blocks, override));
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
   * Count nodes in AST for debug output.
   */
  /**
   * The `.promptscript` directory of another local project when the
   * `@inherit` target `absPath` is that project's file (for example
   * `@inherit ../tool/.promptscript/project`). `@use` keeps the current
   * project's sources.
   * Files of this project, the registry, the vendor dir and the Git cache
   * return undefined.
   */
  private inheritedLocalPath(absPath: string): string | undefined {
    const directory = dirname(absPath);
    if (basename(directory) !== '.promptscript') return undefined;
    const isInside = (root: string): boolean => {
      const rel = relative(root, absPath);
      return !rel.startsWith('..') && !isAbsolute(rel);
    };
    const excludedRoots = [
      this.loader.getLocalPath(),
      this.loader.getRegistryPath(),
      ...(this.options.vendorDir ? [this.options.vendorDir] : []),
    ];
    if (excludedRoots.some(isInside)) return undefined;
    if (absPath.split(sep).includes('.cache')) return undefined;
    return directory;
  }

  private countNodes(ast: Program): number {
    let count = 1; // Program node itself
    if (ast.meta) count++;
    if (ast.inherit) count++;
    count += ast.uses.length;
    count += ast.blocks.length;
    count += ast.extends.length;
    count += ast.overrides?.length ?? 0;
    return count;
  }

  /** `loadAndParse`, where a file which is parsed already gives its warnings again. */
  private parseOnce(
    absPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext
  ): Promise<{ ast: Program | null }> {
    return keepingSkillFileWarnings(
      this.logger,
      () => this.loadAndParse(absPath, sources, dependencies, errors, context),
      () => context.parsedFiles.get(absPath)
    );
  }

  /**
   * Load and parse a file.
   */
  private async loadAndParse(
    absPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext
  ): Promise<{ ast: Program | null }> {
    const cachedFile = context.parsedFiles.get(absPath);
    if (cachedFile) {
      errors.push(...cachedFile.errors);
      return { ast: cachedFile.ast };
    }

    let source: string;
    try {
      source = await this.loadSource(absPath, context);
    } catch (err) {
      if (err instanceof FileNotFoundError) {
        // Directory fallback: if path looks like .prs was appended, try as directory
        if (absPath.endsWith('.prs')) {
          const possibleDir = absPath.slice(0, -4); // strip .prs
          const dirErrors: ResolveError[] = [];
          const dirResult = await this.tryDirectoryScan(
            possibleDir,
            sources,
            dependencies,
            dirErrors
          );
          if (dirResult) {
            errors.push(...dirErrors);
            if (dirResult.ast) {
              context.parsedFiles.set(absPath, {
                ast: dirResult.ast,
                errors: dirErrors,
              });
            }
            return dirResult;
          }
        }
        errors.push(err);
        return { ast: null };
      }
      if (err instanceof ResolveError) {
        errors.push(err);
        return { ast: null };
      }
      throw err;
    }

    // Route .md files through content detection
    if (absPath.endsWith('.md')) {
      const mdErrors: ResolveError[] = [];
      const result = await this.loadAndParseMd(absPath, source, mdErrors);
      errors.push(...mdErrors);
      // Stamp here, not in doResolve: directory scans set their own per-skill path.
      const mdAst = result.ast && stampSkillBaseSource(result.ast, absPath, withoutContentChanges);
      if (mdAst) {
        context.parsedFiles.set(absPath, {
          ast: mdAst,
          errors: mdErrors,
        });
      }
      return { ast: mdAst };
    }

    const parseErrors: ResolveError[] = [];
    const parsed = this.parseSource(source, absPath, parseErrors);
    errors.push(...parseErrors);
    if (!parsed) return { ast: null };

    const ast = stampSkillBaseSource(parsed, absPath, withoutContentChanges);
    context.parsedFiles.set(absPath, {
      ast,
      errors: parseErrors,
    });

    return { ast };
  }

  /**
   * Parse the source of a PromptScript file. Every file goes through here, wherever it is from,
   * so none can write the keys which the resolver keeps on a skill.
   */
  private parseSource(source: string, filename: string, errors: ResolveError[]): Program | null {
    const { ast, errors: parseErrors } = parse(source, { filename });
    errors.push(...parseErrors.map((error) => fromParseError(error)));
    if (!ast) return ast;
    errors.push(...reservedKeyErrors(ast));
    // The error is enough, so these keys get no warning
    return dropInternalSkillKeys(withoutReservedKeys(ast, true), this.logger);
  }

  /**
   * Load and parse a .md file, routing through content detection.
   *
   * If the content looks like PRS (has @identity block), parse as PRS.
   * If it has YAML frontmatter, treat as a skill and synthesize a Program
   * with a @skills block. Resource files alongside SKILL.md and explicit
   * `references:` entries are loaded so registry-imported skills behave the
   * same as locally-discovered ones.
   * Otherwise, treat as raw markdown and synthesize a Program with a @skills
   * block using the filename as the skill name.
   */
  private async loadAndParseMd(
    absPath: string,
    source: string,
    errors: ResolveError[]
  ): Promise<{ ast: Program | null }> {
    const contentType = detectContentType(source);

    if (contentType === 'prs') {
      // Parse as PromptScript
      return { ast: this.parseSource(source, absPath, errors) };
    }

    // skill or raw -> synthesize Program with @skills block
    let parsed: ReturnType<typeof parseSkillMd>;
    try {
      parsed = parseSkillMd(source, absPath, skillFileWarnings(this.logger));
    } catch (error: unknown) {
      errors.push(
        error instanceof ResolveError
          ? error
          : wrapResolveError(
              error,
              `Skill frontmatter parsing failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
              { file: absPath, line: 1, column: 1 }
            )
      );
      return { ast: null };
    }
    const skillName = parsed.name ?? skillNameFromPath(absPath);

    if (!parsed.name) {
      this.logger.verbose(
        `Missing frontmatter in ${absPath} — using filename "${skillName}" as skill name`
      );
    }

    const skillProps: Record<string, Value> = {};
    if (parsed.description) {
      skillProps['description'] = parsed.description;
    }
    if (parsed.content) {
      skillProps['content'] = makeTextContent(parsed.content, absPath, source);
    }
    addParsedSkillMetadata(skillProps, parsed, absPath);
    rememberSkillSource(skillProps, parsed, absPath);

    // Discover resource files alongside the SKILL.md and explicit reference
    // entries. This mirrors the behaviour of resolveNativeSkills() so a skill
    // pulled in via a registry import carries the same resources as a locally
    // discovered one.
    const collected = await collectSkillResources(absPath, parsed, this.logger, this.skillRoots());
    errors.push(...collected.errors);

    if (collected.resources.length > 0) {
      skillProps['resources'] = toSkillResourceValues(collected.resources);
    }

    const program: Program = {
      type: 'Program',
      blocks: [
        placeImportedSkills(
          makeBlock('skills', makeObjectContent({ [skillName]: skillProps }, absPath), absPath)
        ),
      ],
      uses: [],
      extends: [],
      loc: fileLoc(absPath),
    };

    return { ast: program };
  }

  /**
   * The errors of a parent which wins over the file, as for an `@inherit` after other
   * statements. It can replace or change a skill which an earlier `@use` imported.
   */
  private parentWinErrors(
    ast: Program,
    parent: Program,
    blocks: Block[],
    absPath: string
  ): ResolveError[] {
    // `inherit` is set, as this runs while it is merged
    const inherit = ast.inherit!;
    const replaced = findReplacedSkillFiles(ast, parent);
    const duplicate =
      replaced.length > 0
        ? [
            new ResolveError(
              `Duplicate skill name(s) detected when inheriting '${inherit.path.raw}': ` +
                replaced.join(', '),
              inherit.loc
            ),
          ]
        : [];
    const merged = withFileFlags(blocks);
    return [
      ...duplicate,
      ...findSkillMergeErrors(withFileFlags(parent.blocks), merged, ast.blocks),
      ...findSkillMergeErrors(
        withFileFlags(this.withSealsOfOthers(ast.blocks, absPath)),
        merged,
        inherit
      ),
    ];
  }

  /**
   * Resolve @inherit declaration.
   */
  private async resolveInherit(
    ast: Program,
    absPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext,
    history: ProvenanceHistory,
    { parentWins = false, onParent }: InheritOptions = {}
  ): Promise<Program> {
    if (!ast.inherit) {
      return ast;
    }

    const parentPath = this.importPath(ast.inherit, absPath, context);
    this.logger.verbose(`Resolving inherit: ${ast.inherit.path.raw}`);
    this.logger.verbose(`  → ${redactRef(parentPath)}`);

    const imported = parentWins
      ? importedSkillNames(ast, context, this.loader.getRegistryPath())
      : [];
    const parentContext: ResolutionContext =
      imported.length > 0 ? { ...context, importedBeforeInherit: imported } : context;
    try {
      const parent = await this.withImportPlace(ast.inherit.loc, errors, () =>
        parentPath.startsWith(REGISTRY_MARKER_PREFIX)
          ? this.importFromRegistry(parentPath, errors, parentContext)
          : this.resolveWithContext(parentPath, parentContext, undefined, true)
      );
      this.recordImport(ast.inherit.path, parentPath, parent, context);
      sources.push(...parent.sources);
      addDependencyPaths(dependencies, parent.dependencies ?? []);
      errors.push(...parent.errors);
      history.addImport(parent, {
        operation: 'inherit',
        source: deepClone(ast.inherit.loc),
        target: redactRef(parentPath),
        reference: ast.inherit.path.raw,
      });

      if (parent.ast) {
        // Handle parameterized inheritance
        let resolvedParent = parent.ast;
        if (parent.ast.meta?.params || ast.inherit.params) {
          this.logger.debug(`Binding template parameters for ${redactRef(parentPath)}`);
          try {
            const params = bindParams(
              ast.inherit.params,
              parent.ast.meta?.params,
              redactRef(parentPath),
              ast.inherit.loc
            );

            if (params.size > 0) {
              const ctx: TemplateContext = {
                params,
                sourceFile: redactRef(parentPath),
                args: ast.inherit.params,
                trustFileValues: true,
                filled: context.filled,
              };
              resolvedParent = interpolateAST(resolvedParent, ctx);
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
        const inherited = resolveInheritance(resolvedParent, ast);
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
              resolvedParent.blocks,
              fileFieldValues
            )
          : recordRedefinedSkills(
              resolvedParent.blocks,
              inherited.blocks,
              ast.loc.file,
              [],
              fileFieldValues
            );
        history.mergeImport(
          resolvedParent.blocks,
          { before: ast.blocks, after: blocks },
          () => parentWins
        );
        if (!parentWins) {
          onParent?.(resolvedParent.blocks);
          return { ...inherited, blocks };
        }
        errors.push(...this.parentWinErrors(ast, resolvedParent, blocks, absPath));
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
          `Failed to resolve parent: ${err instanceof Error ? err.message : String(err)}`,
          err instanceof ImportPathError ? err.location : shownPlace(ast.inherit.loc, this.origins)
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
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext,
    history: ProvenanceHistory
  ): Promise<Program> {
    let result = ast;

    for (const use of ast.uses) {
      const importPath = this.importPath(use, absPath, context);
      this.logger.verbose(`Resolving import: ${use.path.raw}`);
      this.logger.verbose(`  → ${redactRef(importPath)}`);

      try {
        const imported = await this.withImportPlace(use.loc, errors, () =>
          importPath.startsWith(REGISTRY_MARKER_PREFIX)
            ? this.importFromRegistry(importPath, errors, context)
            : this.resolveWithContext(importPath, context)
        );

        this.recordImport(use.path, importPath, imported, context);
        sources.push(...imported.sources);
        addDependencyPaths(dependencies, imported.dependencies ?? []);
        errors.push(...imported.errors);
        history.addImport(imported, {
          operation: 'use',
          source: deepClone(use.loc),
          target: redactRef(importPath),
          reference: use.path.raw,
          ...(use.alias ? { alias: use.alias } : {}),
        });

        if (imported.ast) {
          let resolvedImport = imported.ast;

          // Extract reserved params (only/exclude/includes/excludes) before they reach bindParams
          const { only, exclude, includes, excludes, remaining } = extractReservedParams(
            use.params
          );

          // Handle template parameter interpolation with remaining (non-reserved) params
          if (imported.ast.meta?.params || remaining.length > 0) {
            this.logger.debug(`Binding template parameters for ${redactRef(importPath)}`);
            try {
              const params = bindParams(
                remaining.length > 0 ? remaining : undefined,
                imported.ast.meta?.params,
                redactRef(importPath),
                use.loc
              );

              if (params.size > 0) {
                const ctx: TemplateContext = {
                  params,
                  sourceFile: redactRef(importPath),
                  args: remaining,
                  trustFileValues: true,
                  filled: context.filled,
                };
                resolvedImport = interpolateAST(resolvedImport, ctx);
                this.logger.debug(`Interpolated ${params.size} parameter(s)`);
              }
            } catch (err) {
              errors.push(
                wrapResolveError(err, err instanceof Error ? err.message : String(err), use.loc)
              );
              continue;
            }
          }

          // Apply block filtering (post-interpolation)
          if (only || exclude) {
            this.logger.debug(
              `Filtering blocks: ${only ? `only=[${only.join(',')}]` : `exclude=[${exclude!.join(',')}]`}`
            );
            resolvedImport = {
              ...resolvedImport,
              blocks: filterBlocks(resolvedImport.blocks, { only, exclude }),
            };
          }

          // Apply skill filtering (post-interpolation, post-block-filter)
          if (includes || excludes) {
            this.logger.debug(
              `Filtering skills: ${includes ? `includes=[${includes.join(',')}]` : `excludes=[${excludes!.join(',')}]`}`
            );
            resolvedImport = filterSkillsBlock(resolvedImport, { includes, excludes });
          }

          // If no inline `into "<path>"` was given, fall back to the
          // skillTargets map from resolver options. When both are set the
          // inline directive wins and we surface a warning so users notice
          // the redundant config entry.
          let effectiveUse = use;
          const fromConfig = this.options.skillTargets?.[use.path.raw];
          if (use.outputDir && fromConfig && use.outputDir !== fromConfig) {
            this.logger.warn(
              `@use ${use.path.raw} into "${use.outputDir}" overrides skillTargets["${use.path.raw}"]="${fromConfig}"`
            );
          } else if (!use.outputDir && fromConfig) {
            effectiveUse = { ...use, outputDir: fromConfig };
          }

          this.logger.debug(
            `Merging import${effectiveUse.alias ? ` as "${effectiveUse.alias}"` : ''}${
              effectiveUse.outputDir ? ` into "${effectiveUse.outputDir}"` : ''
            }`
          );
          const { blocks: blocksBefore } = result;
          result = resolveUses(result, effectiveUse, resolvedImport);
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
            `Failed to resolve import: ${err instanceof Error ? err.message : String(err)}`,
            err instanceof ImportPathError ? err.location : shownPlace(use.loc, this.origins)
          )
        );
      }
    }

    return result;
  }

  /** Compose the inline @use which an @extend added, when it added one. */
  private async composeExtended(
    extended: Program,
    extension: ExtendBlock,
    blocksBefore: readonly Block[],
    run: CompositionRun
  ): Promise<Program> {
    if (!hasPendingComposition(extended.blocks)) return extended;
    // The composition skips a skill which is only a text, so warn about it
    inlineUseSkillNames(extended.blocks, this.logger);
    const composed = await this.resolveComposition(
      extended,
      run.absPath,
      run.sources,
      run.dependencies,
      run.errors,
      run.context,
      run.provenanceEvents,
      run.compositionContext
    );
    run.errors.push(...findSkillMergeErrors(blocksBefore, composed.blocks, extension));
    return composed;
  }

  /**
   * Resolve inline @use declarations within @skills blocks (skill composition).
   */
  private async resolveComposition(
    ast: Program,
    absPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    context: ResolutionContext,
    provenanceEvents: ProvenanceEvent[] = [],
    composition: Pick<CompositionOptions, 'resolutionStack' | 'depth' | 'skillNames'> = {}
  ): Promise<Program> {
    try {
      const inlineUses = ast.blocks
        .filter(isCompositionBlock)
        .flatMap(
          (block) => block.content.inlineUses?.map((declaration) => ({ block, declaration })) ?? []
        );
      const writtenPaths = new Map<string, string>();
      ast = await resolveSkillComposition(ast, {
        currentFile: absPath,
        projectRoot: this.loader.getProjectRoot(),
        filled: context.filled,
        ...composition,
        resolvePath: (ref: string, fromFile: string): string => {
          // Build a PathReference from the raw string, matching how the parser does it
          const isRelative = ref.startsWith('./') || ref.startsWith('../');
          const { path, version } = isRelative ? { path: ref } : splitImportVersion(ref);
          const segments = path.split('/').filter((s) => s !== '.' && s !== '..');

          const pathRef = {
            type: 'PathReference' as const,
            raw: ref,
            segments,
            version,
            isRelative,
            loc: { file: fromFile, line: 1, column: 1, offset: 0 },
          };

          const target = this.compositionPath(pathRef, fromFile, context);
          writtenPaths.set(target, ref);
          return target;
        },
        resolveFile: async (
          subPath: string,
          childContext?: CompositionResolutionContext
        ): Promise<ResolvedCompositionFile> => {
          const marker = context.inlineRegistryImports.get(subPath);
          const written = inlineUses
            .map(({ declaration }) => declaration)
            .filter(({ path }) => path.raw === writtenPaths.get(subPath));
          // A composed phase is independent of the skills which the outer project imported.
          const phaseContext: ResolutionContext = context.importedBeforeInherit?.length
            ? { ...context, importedBeforeInherit: undefined }
            : context;
          const subResult = await this.withImportPlace(written[0]?.loc, errors, () =>
            marker
              ? this.importFromRegistry(marker, errors, phaseContext, childContext)
              : this.resolveWithContext(subPath, phaseContext, childContext)
          );
          context.imports.include(subResult.imports);
          for (const { path } of written)
            this.recordImport(path, marker ?? subPath, subResult, context);
          if (subResult.sources.length > 0) {
            sources.push(...subResult.sources);
          }
          addDependencyPaths(dependencies, subResult.dependencies ?? []);
          if (subResult.errors.length > 0) {
            errors.push(...subResult.errors);
          }
          if (!subResult.ast) {
            throw new ResolveError(`Failed to resolve sub-skill: ${subPath}`);
          }
          // A bundle names the files of this trace, so it has to stay the recorded one
          const { contributions: provenance = subResult.provenance } = subResult;
          return {
            ast: subResult.ast,
            // An inline import of a registry file is named by its path, like a local one.
            provenance: { ...provenance, ...(marker ? { entry: subPath } : {}) },
          };
        },
      });
      provenanceEvents.push(
        ...composedSkills(ast).flatMap(([skillName, composed]) =>
          collectCompositionProvenanceEvents(
            composed,
            inlineUses,
            (declaration) => this.compositionPath(declaration.path, absPath, context),
            skillName
          )
        )
      );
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
   * Resolve an import, and give its errors the place where it is written when it has no text to
   * read. An error of a file which it imports itself has a place already.
   *
   * @param errors - The list to which an import of a repository adds its errors itself
   */
  private async withImportPlace(
    written: SourceLocation | undefined,
    errors: ResolveError[],
    resolveImport: () => Promise<ResolvedAST>
  ): Promise<ResolvedAST> {
    const first = errors.length;
    const imported = await resolveImport();
    if (imported.canonicalAst || !written) return imported;
    const location = shownPlace(written, this.origins);
    const added = errors.splice(first).map((error) => withPlace(error, location));
    errors.push(...added);
    // It can be the same list, with the errors of other imports in it
    if (imported.errors === errors) return imported;
    return { ...imported, errors: imported.errors.map((error) => withPlace(error, location)) };
  }

  private configuredFallback(repoUrl: string): string | undefined {
    const { registries } = this.options;
    return registries ? findFallbackUrl(repoUrl, registries) : undefined;
  }

  /**
   * Refuse an import of a registry file when the project does not know its repository.
   * This runs before any request for it.
   */
  private async assertKnownRepository(
    repoUrl: string,
    path: string,
    location: SourceLocation,
    context: ResolutionContext
  ): Promise<void> {
    const origin =
      context.registryFiles.get(location.file) ?? this.defaultRegistryOrigin(location.file);
    const known = [
      ...aliasUrls(this.options.registries),
      ...Object.keys(this.options.referenceRoots ?? {}),
      ...(this.options.knownRepositories ?? []),
      // A file may name its own repository by URL
      ...(origin ? [origin.repoUrl] : []),
    ];
    if (isListedRepository(repoUrl, known)) return;
    if (findLockedDependency(this.options.lockfile?.dependencies ?? {}, repoUrl, { path })) return;
    const [entry = ''] = context.resolving;
    const { projectRepositories } = context;
    projectRepositories.found ??= this.findProjectRepositories(entry, context);
    if (isListedRepository(repoUrl, await projectRepositories.found)) return;

    const importer = origin
      ? `${relative(origin.root, location.file).split(sep).join('/')} in ${redactRepoUrl(origin.repoUrl)}`
      : location.file;
    throw unknownRepositoryError(repoUrl, importer, location, this.options.registries);
  }

  /**
   * The repositories which the project files import, from the entry at hand and the
   * entries of the project on. It reads local files only, and none of a registry. A file which fails here fails the resolution too.
   */
  private async findProjectRepositories(
    entry: string,
    context: ResolutionContext
  ): Promise<string[]> {
    const repositories: string[] = [];
    const pending = [entry, ...(this.options.projectEntries ?? [])];
    const seen = new Set<string>();
    for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
      if (seen.has(file) || this.isRegistryFile(file, context)) continue;
      seen.add(file);
      const ast = await this.readProjectFile(file, pending, context);
      if (!ast) continue;
      for (const ref of importReferences(ast)) {
        try {
          const target = this.loader.resolveRef(ref, file);
          const marker = parseRegistryMarker(target);
          if (marker) repositories.push(marker.repoUrl);
          else pending.push(target);
        } catch {
          // The resolution of the file reports an invalid reference
        }
      }
    }
    return repositories;
  }

  /** One file of `findProjectRepositories`. Adds the file to read in place of a missing one. */
  private async readProjectFile(
    file: string,
    pending: string[],
    context: ResolutionContext
  ): Promise<Program | null> {
    let source: string;
    try {
      source = await this.loadSource(file, context);
    } catch {
      // `name.prs` can be the folder `name` with a SKILL.md
      if (file.endsWith('.prs')) pending.push(join(file.slice(0, -'.prs'.length), 'SKILL.md'));
      return null;
    }
    if (file.endsWith('.md') && detectContentType(source) !== 'prs') return null;
    return this.parseSource(source, file, []);
  }

  /** The name of an importing file of a registry, `undefined` for one of the project. */
  private registryImporter(importer: string, context: ResolutionContext): string | undefined {
    const origin = context.registryFiles.get(importer) ?? this.defaultRegistryOrigin(importer);
    if (origin) {
      return `${relative(origin.root, importer).split(sep).join('/')} in ${redactRepoUrl(origin.repoUrl)}`;
    }
    const folder = this.loader.getRegistryPath();
    // What a file of a registry folder outside of the project writes is not of the project
    return importer && registryBoundOf(importer, folder, this.loader.getProjectRoot())
      ? importer
      : undefined;
  }

  /** `resolveRegistryImport`, which keeps the warnings about the skill files it reads. */
  private importFromRegistry(
    marker: string,
    errors: ResolveError[],
    context: ResolutionContext,
    compositionContext?: CompositionResolutionContext
  ): Promise<ResolvedAST> {
    return this.keepingWarnings(() =>
      this.resolveRegistryImport(marker, errors, context, compositionContext)
    );
  }

  /**
   * Resolve a remote registry import from a `__registry__:` marker path.
   *
   * Steps:
   * 1. Parse the marker to extract repoUrl, path, version
   * 2. Check lockfile for pinned commit
   * 3. Check RegistryCache for cached version
   * 4. On cache miss: clone via GitRegistry (cloneAtTag for tagged versions)
   * 5. Look for .prs file at the path in the cached repo
   * 6. If no .prs found: call discoverNativeContent() for auto-discovery
   * 7. Parse the result and return as ResolvedAST
   */
  private async resolveRegistryImport(
    marker: string,
    errors: ResolveError[],
    context: ResolutionContext,
    compositionContext?: CompositionResolutionContext
  ): Promise<ResolvedAST> {
    // A stored result was resolved at another depth, which matters when the file composes.
    const isReusable = (): boolean => !compositionContext || !this.composingImports.has(marker);
    const storedPreflight = context.preflightRegistryImports.get(marker);
    const registryCacheKey = importedSkillsCacheKey(marker, context);
    const preflightResult =
      storedPreflight &&
      JSON.stringify(storedPreflight.importedBeforeInherit ?? []) ===
        JSON.stringify(context.importedBeforeInherit ?? [])
        ? storedPreflight
        : undefined;
    if (preflightResult) {
      context.preflightRegistryImports.delete(marker);
      context.unverified.push(...preflightResult.unverified);
      if (preflightResult.type === 'error') {
        throw preflightResult.error;
      }
      if (isReusable()) return preflightResult.result;
    }

    const parsed = parseRegistryMarker(marker);
    if (!parsed) {
      errors.push(new ResolveError(`Invalid registry marker: ${redactRef(marker)}`));
      return {
        ast: null,
        canonicalAst: null,
        sources: [marker],
        errors: [],
        provenance: emptyProvenance(redactRef(marker)),
      };
    }

    const { repoUrl, path: subPath, version } = parsed;
    const dependencies = new Set<string>();

    // Check internal AST cache
    const cached = context.limited.get(registryCacheKey) ?? this.cache.get(registryCacheKey);
    if (this.cacheEnabled && isReusable() && cached) {
      this.logger.debug(`Cache hit (AST): ${redactRef(marker)}`);
      this.noteReuse(cached, context);
      return cached;
    }
    const firstUnverified = context.unverified.length;
    const costOf = countResolvedFile(context.resolving.size);

    const written = context.registryFileImports.get(marker);
    if (written) await this.assertKnownRepository(repoUrl, subPath, written, context);

    const firstDiagnostic = errors.length;
    let resolvingFile: string | undefined;

    try {
      if (this.options.onRegistryImport) {
        const importer = [...context.resolving].slice(-1).join('');
        await this.options.onRegistryImport(
          repoUrl,
          version,
          this.registryImporter(importer, context)
        );
      }

      // Check lockfile for pinned commit
      const lockEntry = findLockedDependency(this.options.lockfile?.dependencies ?? {}, repoUrl, {
        path: subPath,
      })?.[1];
      const effectiveVersion = lockEntry?.version ?? (version || 'latest');
      const lockfileCommit =
        lockEntry?.commit &&
        /^[0-9a-f]{40}$/i.test(lockEntry.commit) &&
        !/^0{40}$/.test(lockEntry.commit)
          ? lockEntry.commit
          : null;
      const markerCommit =
        version && /^[0-9a-f]{40}$/i.test(version) && !/^0{40}$/.test(version) ? version : null;
      const lockedCommit = lockfileCommit ?? markerCommit;
      if (this.options.lockfile && !lockfileCommit) {
        throw new Error(
          `Remote dependency is not pinned by the lockfile: ${redactRepoUrl(repoUrl)}. ` +
            `Run 'prs lock' to pin it, then re-run this command.`
        );
      }

      const requestedRef = lockEntry?.version ?? (version || undefined);
      const tag =
        requestedRef && requestedRef !== 'latest' && !/^[0-9a-f]{40}$/i.test(requestedRef)
          ? requestedRef
          : undefined;

      // Sparse-checkout cone: the parent directory of the import path. Cloning
      // with --filter=blob:none --sparse limits the initial fetch to the blobs
      // of this directory, which turns minutes-long monorepo clones into
      // seconds (see issue #455). Root-level imports keep the full clone.
      const subPathLastSlash = subPath.lastIndexOf('/');
      const sparseCone = subPathLastSlash > 0 ? subPath.slice(0, subPathLastSlash) : undefined;

      // The folder whose files this import needs. A Markdown file at the root can use any file.
      const importedFolder = sparseCone ?? (subPath.endsWith('.md') ? '' : subPath);
      const cloneSource = {
        tag,
        sparseCone,
        lockEntry,
        commit: lockedCommit,
        importedFolder,
      };

      let cachePath: string;
      let vendoredPath: string | null = null;
      const vendorManifest = await this.readVendorManifest();
      if (this.options.vendorDir && existsSync(this.options.vendorDir) && !vendorManifest) {
        throw new Error(`Vendor manifest is missing: ${this.options.vendorDir}`);
      }
      if (this.options.vendorDir && vendorManifest) {
        if (!lockEntry || !lockedCommit) {
          throw new Error(
            `Vendored dependency is not pinned by the lockfile: ${redactRepoUrl(repoUrl)}. ` +
              `Run 'prs lock' to pin it, then re-run this command.`
          );
        }
        vendoredPath = await resolveVendoredRepository(
          this.options.vendorDir,
          repoUrl,
          lockEntry.version,
          lockedCommit,
          {
            withoutGit: this.withoutGit,
            onRead: () => this.noteUnverified(context, repoUrl),
          }
        );
      }

      if (vendoredPath) {
        this.logger.debug(`Vendor hit: ${redactRepoUrl(repoUrl)}@${effectiveVersion}`);
        cachePath = vendoredPath;
      } else if (await this.registryCache.has(repoUrl, effectiveVersion)) {
        this.logger.debug(`Registry cache hit: ${redactRepoUrl(repoUrl)}@${effectiveVersion}`);
        cachePath = this.registryCache.getCachePath(repoUrl, effectiveVersion);

        // If lockfile pins a specific commit, verify the cached repo matches
        if (lockedCommit && !(await this.isCacheAtCommit(cachePath, lockedCommit))) {
          if (this.options.readOnly) {
            throw new Error(
              `Cached registry ${redactRepoUrl(repoUrl)}@${effectiveVersion} does not match locked commit ${lockedCommit}. ` +
                'Read-only resolution cannot repair the registry cache.'
            );
          }
          this.logger.verbose(
            `Registry cache does not match locked commit for ${redactRepoUrl(repoUrl)}. Re-cloning.`
          );
          await this.cloneRegistryIntoCache(repoUrl, effectiveVersion, cloneSource);
        }
      } else {
        if (this.options.readOnly) {
          throw new Error(
            `Registry ${redactRepoUrl(repoUrl)}@${effectiveVersion} is not available in the existing cache. ` +
              'Read-only resolution cannot clone remote registries. Run `prs vendor sync` or `prs compile` first.'
          );
        }
        this.logger.verbose(
          `Registry cache miss, cloning: ${redactRepoUrl(repoUrl)}@${tag ?? 'default'}`
        );
        cachePath = this.registryCache.getCachePath(repoUrl, effectiveVersion);

        // Clone using GitRegistry (partial sparse clone when a cone is known)
        await this.cloneRegistryIntoCache(repoUrl, effectiveVersion, cloneSource);
      }
      dependencies.add(cachePath);
      this.noteUnverified(context, repoUrl);
      if (!vendoredPath && !this.options.readOnly) this.checkouts.set(cachePath, repoUrl);
      this.origins.addRepository(
        cachePath,
        sourceUrls(lockEntry, repoUrl, this.configuredFallback(repoUrl))
      );

      // Resolve the file path within the cached repo. An empty sub-path means
      // the import targets the repository root (e.g. `@use github.com/foo/bar`)
      // so we skip the .prs/.md guess and go straight to auto-discovery.
      const isRoot = subPath === '';
      const isMdPath = !isRoot && subPath.endsWith('.md');
      const resolvedFileName = isRoot
        ? ''
        : isMdPath
          ? subPath
          : subPath.endsWith('.prs')
            ? subPath
            : `${subPath}.prs`;
      const resolvedFullPath = isRoot ? '' : join(cachePath, resolvedFileName);

      const refuse = (reason: string): ResolvedAST => {
        errors.push(new ResolveError(`Path traversal detected: subpath '${subPath}' ${reason}.`));
        return {
          ast: null,
          canonicalAst: null,
          sources: [marker],
          errors,
          provenance: emptyProvenance(redactRef(marker)),
        };
      };

      // Path containment check: ensure resolved path stays within cachePath
      // to prevent directory traversal via crafted subpaths (e.g. ../../etc/passwd)
      if (!isRoot) {
        const rel = relative(resolve(cachePath), resolve(resolvedFullPath));
        if (rel.startsWith('..') || resolve(resolvedFullPath) === resolve(cachePath)) {
          return refuse('escapes repository cache boundary');
        }
      }

      // Before any look at the two places which the import can name. An editor does not follow a
      // link which leads out, also not to see whether it has a target.
      const places = isRoot ? [] : [resolvedFullPath, join(cachePath, subPath)];
      if (!places.every((place) => mayLookAt(place, cachePath))) {
        return refuse('resolves outside the repository cache boundary');
      }

      if (!vendoredPath && existsSync(cachePath) && existsSync(join(cachePath, '.git'))) {
        const imported = { subPath, resolvedFullPath, folder: importedFolder };
        const incomplete = `Cached registry ${redactRepoUrl(repoUrl)}@${effectiveVersion} does not have all files of ${subPath || 'the repository'}`;
        if (!this.options.readOnly) {
          try {
            await this.completeCachedCopy(repoUrl, cachePath, imported, () =>
              this.cloneRegistryIntoCache(repoUrl, effectiveVersion, cloneSource, true)
            );
          } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new Error(`${incomplete}, and they cannot be fetched: ${reason}`, {
              cause: error,
            });
          }
        } else if (!(await this.canReadFiles(repoUrl, cachePath, importedFolder))) {
          throw new Error(
            `${incomplete}. Read-only resolution cannot repair the registry cache. Run \`prs compile\` first.`
          );
        }
      }

      // Checked here, since widening the sparse checkout can add the file
      if (
        !isRoot &&
        existsSync(resolvedFullPath) &&
        !(await isRealPathInside(resolvedFullPath, cachePath))
      ) {
        return refuse('resolves outside the repository cache boundary');
      }

      const fileContext = contextOfFile(context);
      // The result of a file which is too large for an editor still tells which file it is
      const readAccepted = async (read: () => Promise<string>): Promise<string | undefined> => {
        try {
          return await read();
        } catch (error) {
          if (!(error instanceof EditorLimitError)) throw error;
          fileContext.imports.refused = resolvedFullPath;
          errors.push(error);
          return undefined;
        }
      };
      let resolvedAST: Program | null = null;

      if (!isRoot && existsSync(resolvedFullPath) && isMdPath) {
        // Found a .md file — route through content detection
        this.logger.debug(`Found .md file: ${resolvedFullPath}`);
        dependencies.add(resolvedFullPath);
        const source = await readAccepted(() => readSourceText(resolvedFullPath));
        const parsed =
          source === undefined
            ? null
            : (await this.loadAndParseMd(resolvedFullPath, source, errors)).ast;
        resolvedAST =
          parsed && stampSkillBaseSource(parsed, resolvedFullPath, withoutContentChanges);
      } else if (!isRoot && existsSync(resolvedFullPath)) {
        // Found a .prs file — parse it
        this.logger.debug(`Found .prs file: ${resolvedFullPath}`);
        dependencies.add(resolvedFullPath);
        const source = await readAccepted(() => this.loader.load(resolvedFullPath));
        const parsed =
          source === undefined ? null : this.parseSource(source, resolvedFullPath, errors);
        resolvedAST =
          parsed && stampSkillBaseSource(parsed, resolvedFullPath, withoutContentChanges);
      } else if (!isRoot && (await isLink(resolvedFullPath))) {
        errors.push(
          new ResolveError(
            `Cannot resolve registry import: '${subPath}' in ${redactRepoUrl(repoUrl)} is a link and its target is missing.`
          )
        );
      } else if (isMdPath) {
        // Explicit .md path that does not exist — do not fall through to
        // directory auto-discovery (subPath is a file, not a directory).
        errors.push(
          new ResolveError(
            `Cannot resolve registry import: file '${subPath}' not found in ${redactRepoUrl(repoUrl)} (looked for ${resolvedFullPath}). Verify the path inside the repository.`
          )
        );
      } else {
        // No file found — try directory import and auto-discovery
        const discoverDir = isRoot ? cachePath : join(cachePath, subPath);

        // The lexical containment check above covers traversal before discovery.
        if (
          !isRoot &&
          existsSync(discoverDir) &&
          !(await isRealPathInside(discoverDir, cachePath))
        ) {
          return refuse('resolves outside the repository cache boundary');
        }

        if (!isRoot && !existsSync(discoverDir)) {
          errors.push(
            new ResolveError(
              `Cannot resolve registry import: path '${subPath}' does not exist in repository ${redactRepoUrl(repoUrl)} ` +
                `(no file '${resolvedFileName}' and no such folder).`
            )
          );
        } else {
          // The repository root itself is no file or folder in the repository.
          const mayRead = async (path: string): Promise<boolean> =>
            (isRoot && path === cachePath) || (await isRealPathInside(path, cachePath));
          this.logger.debug(
            `No .prs found, trying directory scan and auto-discovery: ${discoverDir}`
          );

          dependencies.add(discoverDir);
          // Scan errors only matter when the scan produced skills: an empty
          // directory scan is the normal path into auto-discovery below.
          const scanErrors: ResolveError[] = [];
          try {
            const dirResult = await this.tryDirectoryScan(
              discoverDir,
              [marker],
              dependencies,
              scanErrors,
              mayRead
            );
            if (dirResult?.ast) {
              resolvedAST = dirResult.ast;
              errors.push(...scanErrors);
            } else {
              resolvedAST = await discoverNativeContent(discoverDir, this.logger, mayRead);

              if (!resolvedAST) {
                const where = isRoot ? '<repository root>' : `'${subPath}'`;
                const hint = isRoot
                  ? ` Specify a sub-path (e.g. ${redactRepoUrl(repoUrl)}/skills/<name>).`
                  : '';
                errors.push(
                  new ResolveError(
                    `Cannot resolve registry import: no .prs file, .md file, or native content at ${where} in ${redactRepoUrl(repoUrl)}.${hint}`
                  )
                );
              }
            }
          } catch (error: unknown) {
            if (!(error instanceof LinkRefusedError)) throw error;
            errors.push(error);
          }
        }
      }

      const sources = [marker];
      const provenanceEvents: ProvenanceEvent[] = [];
      const history = new ProvenanceHistory(provenanceEvents);
      let orderedFile: string | undefined;
      if (resolvedAST && hasStatements(resolvedAST)) {
        if (context.resolving.has(resolvedFullPath)) {
          throw new CircularDependencyError([...context.resolving, resolvedFullPath]);
        }
        resolvingFile = resolvedFullPath;
        context.resolving.add(resolvingFile);
        context.registryFiles.set(resolvingFile, { repoUrl, version, root: cachePath });
        if (hasInlineUses(resolvedAST)) this.composingImports.add(marker);
        const imports: StatementImports = {
          sources,
          dependencies,
          errors,
          history,
          provenanceEvents,
          compositionContext,
          // The skills on the disk of the project are not those of the registry file.
          declareFound: createSkillDeclarer(undefined, resolvingFile, this.logger),
        };
        resolvedAST = await this.resolveStatements(
          resolvedAST,
          resolvingFile,
          fileContext,
          imports
        );
        ({ orderedFile } = imports);
      }

      // As for a local file, after the statements: they bring the seals of other files.
      if (resolvedAST && !isRoot && existsSync(resolvedFullPath)) {
        resolvedAST = recordSeals(resolvedAST, resolvedFullPath);
      }

      const result: ResolvedAST = {
        ast: resolvedAST,
        canonicalAst: resolvedAST ? normalizeProgram(resolvedAST) : null,
        sources: [...new Set(sources)],
        dependencies: [...dependencies],
        errors: [],
        imports: fileContext.imports,
        ...(resolvedAST
          ? history.collect(resolvedAST, redactRef(marker), orderedFile)
          : { provenance: emptyProvenance(redactRef(marker)) }),
      };
      if (resolvedAST) {
        collectDependencyPaths(resolvedAST, dependencies);
        result.dependencies = [...dependencies];
      }
      this.keepWork(result, context, firstUnverified, costOf());

      // A caller reports the errors of a cached result, since a cache hit does not parse again.
      if (this.cacheEnabled && isReusable()) {
        const stored = { ...result, errors: errors.slice(firstDiagnostic) };
        this.keepWork(stored, context, firstUnverified, costOf());
        this.cacheFor(context).set(registryCacheKey, stored);
      }

      return result;
    } finally {
      if (resolvingFile) context.resolving.delete(resolvingFile);
    }
  }

  /**
   * Try scanning a path as a directory of skills.
   *
   * Called when loadAndParse cannot find a .prs file. Checks whether
   * the original path (without .prs) is a real directory, scans it
   * for SKILL.md / dirname.md files, and synthesizes a Program with
   * a @skills block.
   *
   * @returns A parse result if the path is a directory, or null to
   *          let normal error handling continue.
   */
  private async tryDirectoryScan(
    dirPath: string,
    sources: string[],
    dependencies: Set<string>,
    errors: ResolveError[],
    bound?: MayRead
  ): Promise<{ ast: Program | null } | null> {
    dependencies.add(dirPath);
    let stat;
    try {
      stat = await lstat(dirPath);
    } catch {
      return null; // path doesn't exist at all
    }

    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      return null;
    }

    this.logger.verbose(`Directory import detected: ${dirPath}`);
    const mayRead: MayRead = bound ?? ((path) => this.loader.mayRead(path));
    if (!(await mayRead(dirPath))) {
      errors.push(
        new ResolveError(
          this.loader.refusal(dirPath) ??
            `Path traversal detected: '${basename(dirPath)}' links outside the repository.`
        )
      );
      return { ast: null };
    }
    let properties: Record<string, Value>;
    try {
      properties = await this.scanDirectoryForSkills(dirPath, errors, mayRead);
    } catch (error: unknown) {
      // A registry import gives a bound and reports the error itself.
      if (bound || !(error instanceof LinkRefusedError)) throw error;
      errors.push(error);
      return { ast: null };
    }

    if (Object.keys(properties).length === 0) {
      errors.push(new ResolveError(`No skills found in directory: ${dirPath}`));
      return { ast: null };
    }

    this.logger.debug(`Found ${Object.keys(properties).length} skill(s) in directory: ${dirPath}`);

    const program: Program = {
      type: 'Program',
      blocks: [
        placeImportedSkills(makeBlock('skills', makeObjectContent(properties, dirPath), dirPath)),
      ],
      uses: [],
      extends: [],
      loc: fileLoc(dirPath),
    };

    return { ast: program };
  }

  /**
   * Scan a directory for skill files using BFS up to depth 3.
   *
   * The directory may be the skill itself — `@use ./skills/my-tool` pointing at
   * a directory whose own root holds SKILL.md — so that entry is picked up
   * first and wins any name clash with a deeper one.
   *
   * For each subdirectory:
   * - Skip if symlink
   * - Check for SKILL.md first
   * - Fallback: check for <dirname>.md
   * - Ignore other .md files (README, etc.)
   * - If a skill is found, do not recurse deeper into that subdirectory
   *
   * @param dir - Absolute path to the directory to scan
   * @param errors - Accumulator for resource resolution errors
   * @returns Accumulated skill properties keyed by skill name
   */
  private async scanDirectoryForSkills(
    dir: string,
    errors: ResolveError[],
    mayRead: MayRead
  ): Promise<Record<string, Value>> {
    const properties: Record<string, Value> = {};
    const rootSkill = await this.readRootSkill(dir, errors, mayRead);
    if (rootSkill) {
      properties[rootSkill[0]] = rootSkill[1];
    }

    const queue: Array<{ path: string; depth: number }> = [{ path: dir, depth: 0 }];

    while (queue.length > 0) {
      const { path: currentDir, depth } = queue.shift()!;

      let entries;
      try {
        entries = await readdir(currentDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || hasGitSegment(entry.name)) continue;
        if (entry.isSymbolicLink()) continue;

        const subDir = join(currentDir, entry.name);

        // Check for symlinked directory via lstat
        let subStat;
        try {
          subStat = await lstat(subDir);
        } catch {
          continue;
        }
        if (subStat.isSymbolicLink()) continue;

        // Try SKILL.md first
        const skillMdPath = join(subDir, 'SKILL.md');
        let foundSkill = false;

        try {
          const skillContent = await this.readSkillFile(skillMdPath, mayRead);
          const skillErrors: ResolveError[] = [];
          const [skillName, skillProps] = await this.buildSkillFromMd(
            skillMdPath,
            skillContent,
            entry.name,
            skillErrors
          );

          // Shallower skills win: the first entry found for a name is kept.
          if (!Object.hasOwn(properties, skillName)) {
            properties[skillName] = skillProps;
            errors.push(...skillErrors);
          }
          foundSkill = true;
          this.logger.debug(`Found skill "${skillName}" via SKILL.md in ${subDir}`);
        } catch (error: unknown) {
          if (error instanceof ResolveError) {
            throw error;
          }
          // SKILL.md not found, try dirname.md fallback
          const dirnameMdPath = join(subDir, `${entry.name}.md`);
          try {
            const fallbackContent = await this.readSkillFile(dirnameMdPath, mayRead);
            const skillErrors: ResolveError[] = [];
            const [skillName, skillProps] = await this.buildSkillFromMd(
              dirnameMdPath,
              fallbackContent,
              skillNameFromPath(dirnameMdPath),
              skillErrors
            );

            if (!Object.hasOwn(properties, skillName)) {
              properties[skillName] = skillProps;
              errors.push(...skillErrors);
            }
            foundSkill = true;
            this.logger.debug(
              `Found skill "${skillName}" via ${basename(dirnameMdPath)} in ${subDir}`
            );
          } catch (error: unknown) {
            if (error instanceof ResolveError) {
              throw error;
            }
            // Neither file found, will recurse if depth allows
          }
        }

        // Only recurse deeper if no skill was found at this level
        if (!foundSkill && depth < 3) {
          queue.push({ path: subDir, depth: depth + 1 });
        }
      }
    }

    return properties;
  }

  /**
   * Read a SKILL.md sitting at the root of an imported directory.
   *
   * A skill directory is a valid import target on its own, so `@use ./my-skill`
   * resolves the skill the directory holds rather than treating the directory
   * as a container of other skills.
   *
   * @param dir - Absolute path to the imported directory
   * @param errors - Accumulator for resource resolution errors
   * @returns The skill name and properties, or null when the directory holds no SKILL.md
   */
  private async readRootSkill(
    dir: string,
    errors: ResolveError[],
    mayRead: MayRead
  ): Promise<[string, Record<string, Value>] | null> {
    const skillMdPath = join(dir, 'SKILL.md');

    let source: string;
    try {
      source = await this.readSkillFile(skillMdPath, mayRead);
    } catch (error: unknown) {
      if (error instanceof ResolveError) {
        throw error;
      }
      return null;
    }

    const skill = await this.buildSkillFromMd(skillMdPath, source, basename(dir), errors);
    this.logger.debug(`Found skill "${skill[0]}" via SKILL.md in ${dir}`);
    return skill;
  }

  /** The folders to which a link beside a skill may lead. */
  private skillRoots(): string[] {
    return [this.loader.getRegistryPath(), this.loader.getProjectRoot()];
  }

  /**
   * Whether a file has a path of a list beside it. A link which an editor may not follow is one,
   * and its reader refuses it.
   */
  private isListedFile(listing: string, path: string): boolean {
    const folder = dirname(listing);
    const file = resolve(folder, path);
    return !mayLookAt(file, folder, ...this.skillRoots()) || existsSync(file);
  }

  /** Read a skill file of a directory scan, after a check of where it leads. */
  private async readSkillFile(path: string, mayRead: MayRead): Promise<string> {
    if (!mayLookAt(path, dirname(path), ...this.skillRoots())) {
      throw new LinkRefusedError(path, this.loader.refusal(path));
    }
    if (!existsSync(path)) {
      if (await isLink(path)) {
        this.logger.warn(`Skipped ${path}: the target of the link is missing.`);
      }
    } else if (!(await mayRead(path))) {
      throw new LinkRefusedError(path, this.loader.refusal(path));
    }
    return readSourceText(path);
  }

  /**
   * Build a skill definition from a SKILL.md file found during a directory scan.
   *
   * Carries the same payload as a locally discovered skill: metadata from the
   * frontmatter plus every resource file that travels with the skill directory,
   * so `references/`, `scripts/` and data files survive a directory import.
   *
   * @param skillMdPath - Absolute path to the skill markdown file
   * @param source - Raw markdown content
   * @param fallbackName - Skill name used when the frontmatter declares none
   * @param errors - Accumulator for resource resolution errors
   * @returns The skill name and its synthesized properties
   */
  private async buildSkillFromMd(
    skillMdPath: string,
    source: string,
    fallbackName: string,
    errors: ResolveError[]
  ): Promise<[string, Record<string, Value>]> {
    const parsed = parseSkillMd(source, skillMdPath, skillFileWarnings(this.logger));
    const skillName = parsed.name ?? fallbackName;

    const skillProps: Record<string, Value> = {};
    if (parsed.description) {
      skillProps['description'] = parsed.description;
    }
    if (parsed.content) {
      skillProps['content'] = makeTextContent(parsed.content, skillMdPath, source);
    }
    addParsedSkillMetadata(skillProps, parsed, skillMdPath);
    rememberSkillSource(skillProps, parsed, skillMdPath);
    skillProps['__baseSource'] = skillMdPath;

    const collected = await collectSkillResources(
      skillMdPath,
      parsed,
      this.logger,
      this.skillRoots()
    );
    errors.push(...collected.errors);
    if (collected.resources.length > 0) {
      skillProps['resources'] = toSkillResourceValues(collected.resources);
    }

    return [skillName, skillProps];
  }

  /**
   * Clear the resolution cache.
   */
  clearCache(): void {
    this.changes++;
    this.completeFolders.clear();
    this.abandonedLocks.clear();
    this.cache.clear();
  }

  /**
   * Invalidate cached resolutions affected by changed files.
   *
   * @param changedPaths - Files or directories that changed
   */
  invalidate(changedPaths: readonly string[]): void {
    this.completeFolders.clear();
    this.abandonedLocks.clear();
    if (changedPaths.length === 0) return;
    this.changes++;

    const normalizedChanges = changedPaths.map((path) =>
      isAbsolute(path) ? resolve(path) : resolve(this.loader.getProjectRoot(), path)
    );
    for (const [cacheKey, result] of this.cache) {
      const dependencies = result.dependencies ?? result.sources;
      if (dependencies.length === 0) {
        this.cache.delete(cacheKey);
        continue;
      }

      const affected = dependencies.some((dependency) => {
        if (!isAbsolute(dependency)) return false;
        const normalizedDependency = resolve(dependency);
        return normalizedChanges.some((changedPath) => {
          const relation = relative(normalizedDependency, changedPath);
          return (
            relation === '' ||
            (relation !== '..' && !relation.startsWith(`..${sep}`) && !isAbsolute(relation))
          );
        });
      });
      if (affected) this.cache.delete(cacheKey);
    }
  }

  /** The vendor folder, unless it leads out of the project of an editor, which does not follow it. */
  private openVendorDir(): string | undefined {
    const { vendorDir } = this.options;
    if (!vendorDir || !this.withoutGit) return vendorDir;
    return isEditorRegistry(vendorDir, this.loader.getProjectRoot(), []) ? vendorDir : undefined;
  }

  /** The manifest of the vendor folder. An editor reads none which leads out of the project. */
  private async readVendorManifest(): Promise<VendorManifest | null> {
    if (!this.options.vendorDir) return null;
    const vendorDir = this.openVendorDir();
    if (!vendorDir) {
      throw new Error('The vendor folder leads out of the project, so it is not read.');
    }
    return loadVendorManifest(vendorDir);
  }

  /**
   * Verify integrity hashes for registry reference files.
   * Reads each referenced file from the registry cache and compares its
   * hash against the lockfile entry.
   *
   * @param lockfile - Lockfile with reference hashes
   * @returns Array of errors for mismatched references
   */
  async verifyReferenceHashes(lockfile: Lockfile): Promise<ResolveError[]> {
    if (!this.withoutGit) return this.compareReferenceHashes(lockfile);
    try {
      return await runWithEditorLimits(() => this.compareReferenceHashes(lockfile));
    } catch (error) {
      // Only a limit gets here, which is a ResolveError
      return [wrapResolveError(error, String(error))];
    }
  }

  private async compareReferenceHashes(lockfile: Lockfile): Promise<ResolveError[]> {
    if (!lockfile.references) return [];
    const errors: ResolveError[] = [];
    try {
      const isVendored = Boolean(await this.readVendorManifest());
      for (const [key, { hash }] of Object.entries(lockfile.references)) {
        const parts = key.split('\0');
        if (parts.length !== 3) continue;
        const [repoUrl, path, version] = parts as [string, string, string];
        const reference = { repoUrl, path, version, hash, isVendored };
        await this.compareReferenceHash(lockfile, reference).catch((error: unknown) => {
          errors.push(referenceError(error));
        });
      }
    } catch (error) {
      errors.push(referenceError(error));
    }
    return errors;
  }

  private noteUnverifiedReference(repoUrl: string): void {
    if (this.withoutGit) this.unverifiedReferences.add(redactRepoUrl(repoUrl));
  }

  /** Throws when a reference file is missing, may not be read or does not have its locked hash. */
  private async compareReferenceHash(
    lockfile: Lockfile,
    reference: LockedReference
  ): Promise<void> {
    const { repoUrl, path, hash, isVendored } = reference;
    const repositoryPath = isVendored
      ? await this.vendoredReferenceFolder(lockfile, repoUrl)
      : await this.referenceFolder(lockfile, reference);
    const fullPath = join(repositoryPath, path);
    // Before a look at the disk, else the error tells if a file outside is there
    const isInside =
      isInsideCachePath(fullPath, repositoryPath) && mayLookAt(fullPath, repositoryPath);
    if (isInside && !existsSync(fullPath)) {
      throw new Error(
        `${isVendored ? 'Vendored reference' : 'Reference'} file is missing: ${path}`
      );
    }
    if (!isInside || !(await isRealPathInside(fullPath, repositoryPath))) {
      throw new Error(`Reference path escapes its repository: ${path}`);
    }

    this.noteUnverifiedReference(repoUrl);
    if (hashContent(await readSourceBytes(fullPath)) !== hash) {
      throw new Error(
        `Reference file hash mismatch: ${path} has changed since last lock. Run \`prs lock --update\` to accept changes.`
      );
    }
  }

  /** The vendored copy which holds the references of a repository. */
  private async vendoredReferenceFolder(lockfile: Lockfile, repoUrl: string): Promise<string> {
    const dependency = lockfile.dependencies[repoUrl];
    if (!dependency) {
      throw new Error(`Vendored reference repository is not pinned: ${redactRepoUrl(repoUrl)}`);
    }
    const folder = await resolveVendoredRepository(
      this.options.vendorDir!,
      repoUrl,
      dependency.version,
      dependency.commit,
      { withoutGit: this.withoutGit, onRead: () => this.noteUnverifiedReference(repoUrl) }
    );
    if (!folder) {
      throw new Error(`Vendored reference repository is missing: ${redactRepoUrl(repoUrl)}`);
    }
    return folder;
  }

  /** The checkout of the default registry or the cached copy which holds a reference. */
  private async referenceFolder(
    lockfile: Lockfile,
    { repoUrl, path, version }: LockedReference
  ): Promise<string> {
    const configuredRoots = Object.entries(this.options.referenceRoots ?? {}).find(
      ([configuredRepoUrl]) => repositoryKey(configuredRepoUrl) === repositoryKey(repoUrl)
    )?.[1];
    // Before the configured folder is used, since it refuses a version which is no name of a folder
    const cachePaths = sameRepositoryUrls(repoUrl, this.options.registries).map((url) =>
      this.registryCache.getCachePath(url, version)
    );
    const configured = configuredRoots?.find((root) => existsSync(root));
    if (configured !== undefined) return configured;
    const commit = lockfile.dependencies[repoUrl]?.commit;
    return (
      (await this.cacheFolderAt(cachePaths, path, commit)) ??
      this.registryCache.getCachePath(repoUrl, version)
    );
  }

  /**
   * Get the file loader.
   */
  getLoader(): FileLoader {
    return this.loader;
  }
}

/**
 * Create a resolver with the given options.
 *
 * @param options - Resolver options
 * @returns A new Resolver instance
 */
export function createResolver(options: ResolverOptions): Resolver {
  return new Resolver(options);
}
