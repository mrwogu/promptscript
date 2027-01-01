/**
 * Inheritance and import resolution for PromptScript files.
 *
 * Handles file loading, dependency resolution, and merging of inherited properties
 * to produce a fully resolved AST.
 *
 * @packageDocumentation
 */

// Main resolver
export { Resolver, createResolver } from './resolver.js';
export type { ResolverOptions, ResolvedAST } from './resolver.js';
export { createEditorResolver } from './editor-resolver.js';
export { assertVerifiedResolution } from './without-git.js';
export { ImportTargets } from './import-targets.js';
export type { WrittenImport } from './import-targets.js';

// File loader
export {
  FileLoader,
  REGISTRY_MARKER_PREFIX,
  parseRegistryMarker,
  buildRegistryMarker,
} from './loader.js';
export type { LoaderOptions } from './loader.js';

// Markdown content detection
export { detectContentType, type ContentType } from './content-detector.js';

// Registry implementations
export {
  FileSystemRegistry,
  HttpRegistry,
  CompositeRegistry,
  createFileSystemRegistry,
  createHttpRegistry,
  createCompositeRegistry,
  type Registry,
  type FileSystemRegistryOptions,
  type HttpRegistryOptions,
  type CompositeRegistryOptions,
} from './registry.js';

// Git executable
export { getGitCommand, resolveWindowsGit, resolveWindowsProgram } from './git-executable.js';
export { absolutePathEnvironment } from './git-environment.js';

// Git registry
export {
  GitRegistry,
  createGitRegistry,
  validateRemoteAccess,
  warnFallbackUsed,
  isSemverRange,
  versionSatisfiesRange,
  GitCloneError,
  GitAuthError,
  GitRefNotFoundError,
  DEFAULT_GIT_TIMEOUT_MS,
  GIT_TIMEOUT_ENV_VAR,
  normalizeGitTimeout,
  type GitRegistryOptions,
  type GitAuthOptions,
  type RemoteValidation,
  type RemoteValidationOptions,
} from './git-registry.js';

// Git utilities
export {
  isGitUrl,
  parseGitUrl,
  normalizeGitUrl,
  repositoryAddress,
  assertRepositoryAddress,
  isHiddenUrl,
  buildAuthenticatedUrl,
  getCacheKey,
  parseVersionedPath,
  hasUnsafePathParts,
  shownRefusedUrl,
  isKnownGitHost,
  getWebUrl,
  redactUrl,
  redactAbout,
  redactRepoUrl,
  stripUrlCredentials,
  type ParsedGitUrl,
  type ParsedVersionedPath,
} from './git-url-utils.js';

export {
  lockRepositoryUrl,
  stripLockfileCredentials,
  restoreLockfileCredentials,
  hasLockfileCredentials,
  sameRepositoryUrls,
  repositoryKey,
  findLockedDependency,
  findLockedReference,
  type LockLookupOptions,
  type LockConflictHandler,
} from './lock-credentials.js';

// Git cache manager
export {
  GitCacheManager,
  createGitCacheManager,
  type GitCacheManagerOptions,
  type CacheMetadata,
  type CacheEntry,
} from './git-cache-manager.js';

export { CheckoutTakenOverError, waitForCheckout } from './checkout-lock.js';
export { folderIdentity, readReplaceable } from './checkout-swap.js';

// Registry cache (hierarchical, for semver tag resolution)
export { RegistryCache } from './registry-cache.js';

// Vendor registry (offline / CI builds)
export { VendorRegistry, createVendorRegistry } from './vendor-registry.js';
export {
  VENDOR_MANIFEST_FILE,
  VENDOR_GIT_DIR,
  getVendorRepositoryRelativePath,
  getVendoredRepositoryPath,
  hashVendorRepository,
  isValidVendorManifest,
  loadVendorManifest,
  verifyGitRepositoryCheckout,
  resolveVendoredRepository,
  verifyVendoredGitRepository,
} from './vendor-manifest.js';
export type { VendorManifest, VendorManifestEntry } from './vendor-manifest.js';

// Inheritance resolution
export { resolveInheritance } from './inheritance.js';

// Import resolution
export {
  resolveUses,
  isImportMarker,
  getImportAlias,
  getOriginalBlockName,
  IMPORT_MARKER_PREFIX,
  filterBlocks,
  filterSkillsBlock,
  extractReservedParams,
  type BlockFilterOptions,
  type SkillFilterOptions,
  type ReservedParamsResult,
} from './imports.js';

// Block alias normalization
export { normalizeBlockAliases } from './normalize.js';

// Extension resolution
export { applyExtends } from './extensions.js';

// Skill composition resolution
export { resolveSkillComposition } from './skill-composition.js';
export type { CompositionOptions } from './skill-composition.js';

// Guard requires resolution
export { resolveGuardRequires } from '@promptscript/core';
export type { GuardRequiresOptions } from '@promptscript/core';

// Skill resolution
export {
  resolveNativeSkills,
  resolveNativeCommands,
  parseAgentMd,
  parseSkillMd,
  extractSkillFrontmatter,
  getSkillFrontmatterLocations,
  skillNameFromPath,
  interpolateSkillContent,
} from './skills.js';
export type {
  NativeSkillOptions,
  ParsedSkillMd,
  SkillFrontmatterBlock,
  SkillFrontmatterLocations,
  FrontmatterString,
} from './skills.js';

// Skill resource collection
export { collectSkillResources, toSkillResourceValues } from './skill-resources.js';
export type { CollectedSkillResources } from './skill-resources.js';

// Skill frontmatter validation (Agent Skills spec compliance)
export { validateSkillFrontmatter, formatSkillValidationIssues } from './skill-validation.js';
export type {
  SkillValidationIssue,
  SkillValidationOptions,
  SkillValidationResult,
  SkillValidationSeverity,
} from './skill-validation.js';

// Template interpolation (re-export from core for backwards compatibility)
export {
  bindParams,
  interpolateText,
  interpolateContent,
  interpolateAST,
  isTemplateExpression,
  type TemplateContext,
} from '@promptscript/core';

// Alias resolver
export {
  expandAlias,
  findFallbackUrl,
  findRegistryEntry,
  validateAlias,
  validateRegistriesConfig,
  type ExpandedAlias,
  type RegistriesValidationResult,
} from './alias-resolver.js';

// Auto-discovery
export { discoverNativeContent } from './auto-discovery.js';

// AST factory helpers
export { makeBlock, makeObjectContent, makeTextContent, VIRTUAL_LOC } from './ast-factory.js';

// Reference integrity hashing
export {
  hashContent,
  buildReferenceKey,
  isInsideCachePath,
  isRealPathInside,
} from './reference-hasher.js';

// Which files belong to a registry folder, and where links of the project may lead
export {
  assertLinksStayInRepository,
  assertWriteStaysInProject,
  isReachedInRepository,
  registryBoundOf,
} from './repository-files.js';

// Standalone resolve function
import type { ResolvedAST, ResolverOptions } from './resolver.js';
import { createResolver } from './resolver.js';

/**
 * Options for standalone resolve function.
 */
export interface ResolveOptions extends ResolverOptions {
  /** Reuse an existing resolver instance */
  resolver?: Resolver;
}

// Forward declaration to avoid circular deps
interface Resolver {
  resolve(entryPath: string): Promise<ResolvedAST>;
}

/**
 * Resolve a PromptScript file with a standalone function.
 *
 * @param entryPath - Path to the entry file
 * @param options - Resolution options
 * @returns Resolved AST with sources and errors
 *
 * @example
 * ```typescript
 * import { resolve } from '@promptscript/resolver';
 *
 * const result = await resolve('./project.prs', {
 *   registryPath: '/path/to/registry',
 *   localPath: process.cwd(),
 * });
 *
 * if (result.ast) {
 *   console.log('Resolved successfully');
 * }
 * ```
 */
export async function resolve(entryPath: string, options: ResolveOptions): Promise<ResolvedAST> {
  const { resolver, ...resolverOptions } = options;

  if (resolver) {
    return resolver.resolve(entryPath);
  }

  const r = createResolver(resolverOptions);
  return r.resolve(entryPath);
}

export { SKILL_FIELD_NAMES } from './skill-prs-fields.js';
