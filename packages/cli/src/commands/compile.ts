import { dirname, basename, resolve, isAbsolute, relative } from 'node:path';
import { homedir } from 'node:os';
import { access, mkdir, readFile, stat } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { constants, readdirSync, readFileSync, existsSync, lstatSync } from 'node:fs';
import chokidar from 'chokidar';
import { minimatch } from 'minimatch';
import type { CompileOptions } from '../types.js';
import type {
  Logger,
  PromptScriptConfig,
  TargetEntry,
  TargetConfig,
  Lockfile,
  MarkerMode,
} from '@promptscript/core';
import { openLockfile } from '../utils/lock-credentials.js';
import {
  classifyOutputResource,
  collectSkillResourcePaths,
  ErrorCode,
  isValidLockfile,
  PSError,
  describeOutputCollision,
  isMainFileCollision,
} from '@promptscript/core';
import { codexConfigNote } from '../utils/codex-config-note.js';
import {
  differsInLineEndingsOnly,
  differsOnlyInMarkerProvenance,
  isSameOutput,
  withLf,
} from '../utils/markers.js';
import { isExecutableBitDrift } from '../utils/file-mode.js';

import type { CompileResult, FormatterOutput } from '@promptscript/compiler';
import { findConfigFile, loadEffectiveConfig } from '../config/loader.js';
import { resolvePrettierOptions } from '../prettier/loader.js';
import { createSpinner, ConsoleOutput, isVerbose, isDebug } from '../output/console.js';
import { Compiler } from '@promptscript/compiler';
import { isTTY } from '../output/pager.js';
import { type CliServices, createDefaultServices } from '../services.js';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import { printableConfig } from '../utils/printable-config.js';
import { parseYaml } from '../utils/yaml.js';
import {
  isPathInsideDir,
  isPathInsideDirFolded,
  validateOutputPath,
} from '../utils/conflict-detector.js';
import {
  cleanupManagedOutputs,
  getDroppedHookNames,
  createHookOutputSafely,
  isCodexConfigPath,
  isHookOutputPath,
  isPromptScriptOwnedHookOutput,
  migrateCodexConfig,
  findKeptAllowRules,
  mergePromptScriptHookOutput,
  replacesHookOutput,
  unreadableMergeNote,
  removeHookOutputIfUnchanged,
  removeStaleGeneratedFiles,
  rewriteHookOutputIfUnchanged,
} from '../utils/managed-output-cleanup.js';
import {
  buildGeneratedManifest,
  ambiguousSkillRemovalWarning,
  createOwnershipCheck,
  withoutReplacedSources,
  universalSkillsKeys,
  withRecordedHashes,
  type SkillSources,
  findRecoveredFiles,
  findStaleManifestFiles,
  GENERATED_MANIFEST_FILE,
  parseGeneratedManifest,
  readRecords,
  type StaleManifestFiles,
  recordsOf,
  cleanupRecords,
  withKeptFiles,
  renderGeneratedManifest,
  type GeneratedManifest,
  type ManifestScope,
  findManifestProblem,
  manifestProblem,
  type ManifestProblem,
  keepsGeneratedManifest,
  manifestProject,
} from '../utils/generated-manifest.js';
import { withManifestLock } from '../utils/manifest-lock.js';
import { fixSkillFileCase } from '../utils/skill-file-case.js';
import { writeFileAtomic } from '../utils/write-file-atomic.js';
import { trackSkillSources } from '../utils/skill-sources.js';
import {
  detectLegacyFactorySettingsHooks,
  getFactoryHooksFile,
  prepareLegacyFactoryMigration,
  type LegacyFactoryMigrationPlan,
} from '../utils/legacy-factory-hooks.js';
import { loadBundledSkillContent } from '../utils/bundled-skill.js';
import { formatEditedStaleHint, formatKeptFilesHint } from '../utils/output-ownership.js';
import {
  finalizeOutputPlan,
  layOutAsPlanned,
  replaceOverlongWarnings,
  withoutInjectedHeader,
} from '../utils/output-plan.js';
import {
  describeChangedLinkedSkills,
  describeFileBelowLink,
  describeLinkedSkills,
  findChangedLinkedSkills,
  findLinkedSkills,
  isBelowLink,
  isInLinkedSkill,
  isMarkedOutput,
  staleFilesBelowLinks,
  type LinkedSkills,
  withoutFilesBelowLinks,
} from '../utils/linked-skills.js';
import {
  assertNoGrownSkills,
  describeKeptSkill,
  describeOldSkillFiles,
  describeSkillsWithoutFiles,
  findInstalledSkills,
  keepSkillSources,
  type InstalledSkills,
} from '../utils/installed-skills.js';
import {
  collectSkillBaseDirs,
  filterOutputsByResources,
  parseResourceSelection,
  unknownResourceKindsMessage,
} from '../utils/resource-filter.js';
import { describeProtectedUserFile } from '../utils/global-output-safety.js';
import {
  getBuildProfile,
  getBuildProfiles,
  getOutputFolders,
  getSharedSettings,
} from '../utils/build-profile.js';
import { parseTargetEntries } from '../utils/target-config.js';
import { validatorTargets } from '../utils/validator-config.js';
import {
  projectResolverOptions,
  type ProjectResolverContext,
  resolveProjectConfigPath,
  resolveProjectPath,
  resolveProjectRoot,
} from '../utils/project-config.js';
import { PS5008_OUTPUT_IN_RELEASE_DIRECTORY, ReleaseError } from './release/errors.js';
import { redactUrl } from '@promptscript/resolver';
import { stripControlCharacters } from './release/git.js';
import { RELEASE_DIRECTORY } from './release/layout.js';
import { messageWithCode } from '../utils/located-errors.js';
import { printableWarning } from '../utils/resolver-warnings.js';

async function loadCompileLockfile(
  projectRoot: string,
  logger: Logger
): Promise<Lockfile | undefined> {
  const lockfilePath = resolve(projectRoot, 'promptscript.lock');
  if (!existsSync(lockfilePath)) {
    return undefined;
  }
  try {
    const lockfileContent = await readFile(lockfilePath, 'utf-8');
    const parsed: unknown = parseYaml(lockfileContent, { maxAliasCount: 100 });
    if (!isValidLockfile(parsed)) {
      throw new Error(`Invalid lockfile: ${lockfilePath}`);
    }
    logger.verbose(`Loaded lockfile from ${lockfilePath}`);
    return parsed;
  } catch (error) {
    throw new Error(`Unable to read lockfile: ${lockfilePath}`, { cause: error });
  }
}

/**
 * Create a logger that outputs to ConsoleOutput based on log level.
 */
function createCliLogger(): Logger {
  return {
    verbose: (message: string) => {
      if (isVerbose() || isDebug()) {
        ConsoleOutput.verbose(message);
      }
    },
    debug: (message: string) => {
      if (isDebug()) {
        ConsoleOutput.debug(message);
      }
    },
    warn: (message: string) => {
      ConsoleOutput.warn(printableWarning(message));
    },
  };
}

interface EmptyTargetsContext {
  /** Profile passed via --build, also set for each profile of --all-builds */
  buildName: string | undefined;
  /** True when the entries came from the profile instead of the top-level list */
  fromBuildProfile: boolean;
  /** Entries before the enabled filter, used to separate "disabled" from "absent" */
  entries: TargetEntry[] | undefined;
  availableBuilds: string[];
}

/**
 * Describe why a compile run resolved zero targets.
 * The hint names the config key that has to change, so a run that already
 * passed --build or --all-builds is never told to pass it again.
 */
function describeEmptyTargets(context: EmptyTargetsContext): string {
  const { buildName, fromBuildProfile, entries, availableBuilds } = context;
  const location =
    fromBuildProfile && buildName ? `config.builds.${buildName}.targets` : 'config.targets';

  if (entries && entries.length > 0) {
    const source =
      fromBuildProfile && buildName ? `Build profile "${buildName}"` : 'promptscript.yaml';
    return `All compilation targets are disabled. ${source} lists only targets with "enabled: false" - enable at least one in ${location}.`;
  }

  if (buildName) {
    return fromBuildProfile
      ? `Build profile "${buildName}" lists no compilation targets. Add them to ${location}.`
      : `Build profile "${buildName}" inherits targets from config.targets, which is empty. Add targets to config.builds.${buildName}.targets or config.targets.`;
  }

  if (availableBuilds.length > 0) {
    return `No compilation targets configured in config.targets. Compile a named build profile with --build <name> (available: ${availableBuilds.join(', ')}) or use --all-builds.`;
  }

  return 'No compilation targets configured. Add a "targets" list to promptscript.yaml or run: prs init';
}

function resolveOutputBase(projectRoot: string, output: string | undefined): string {
  if (!output) return projectRoot;
  return resolveProjectPath(projectRoot, output);
}

function validateWritePathSymlinks(outputPath: string, outputRoot: string): string | undefined {
  const root = resolve(outputRoot);
  const candidate = resolve(root, outputPath);
  const relativePath = relative(root, candidate);
  if (relativePath === '' || relativePath.startsWith('..') || isAbsolute(relativePath)) return;

  let current = root;
  for (const segment of relativePath.split(/[\\/]/)) {
    current = resolve(current, segment);
    let stat: ReturnType<typeof lstatSync> | undefined;
    try {
      stat = lstatSync(current);
    } catch (error: unknown) {
      if (
        error instanceof Error &&
        'code' in error &&
        (error as NodeJS.ErrnoException).code === 'ENOENT'
      ) {
        break;
      }
      return `Output path "${outputPath}" cannot be checked for symbolic links`;
    }
    if (stat?.isSymbolicLink()) {
      return `Output path "${outputPath}" traverses a symbolic link`;
    }
  }
  return undefined;
}

/**
 * Read a file, returning undefined when it cannot be read.
 * Unreadable files fall through to overwrite protection.
 */
async function readFileOrUndefined(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf-8');
  } catch {
    return undefined;
  }
}

/**
 * User response when prompted about overwriting a file.
 */
type OverwriteResponse = 'yes' | 'no' | 'all';

/** Said of a JSON file without a record: it has no marker which could tell. */
const CANNOT_TELL = 'PromptScript cannot tell if it generated this file';

/**
 * Prompt the user about overwriting a file.
 * Returns 'yes' to overwrite this file, 'no' to skip, 'all' to overwrite all remaining.
 */
async function promptForOverwrite(
  filePath: string,
  note: string,
  services: CliServices,
  unprovable = false
): Promise<OverwriteResponse> {
  const reason = unprovable
    ? `File exists and ${CANNOT_TELL}`
    : 'File exists and was not generated by PromptScript';
  const response = await services.prompts.select({
    message: `${reason}: ${filePath}${note}\nOverwrite?`,
    choices: [
      { name: 'No (skip this file)', value: 'no' as const },
      { name: 'Yes (overwrite this file)', value: 'yes' as const },
      { name: 'All (overwrite all remaining files)', value: 'all' as const },
    ],
    default: 'no' as const,
  });
  return response;
}

/**
 * Result of writing outputs.
 */
interface WriteResult {
  written: string[];
  /** Written files where only the executable bit changed */
  modeOnly: string[];
  created: string[];
  skipped: string[];
  /** Files of skill folders which are links to the same skill in another folder */
  linked: FormatterOutput[];
  /** Files of installed skills, which are not written */
  installed: FormatterOutput[];
  unchanged: string[];
  /** Unchanged files which this run was writing when another run got there first */
  accepted: Map<string, string>;
  /** Dry run only: files in the way that compile would not overwrite */
  conflicts: string[];
  /** Files merged with settings of the user, which PromptScript does not own */
  merged: string[];
  /** Conflicts which are JSON files without a record */
  unprovable: string[];
  /** Skill files that had a marker before this run */
  markedBefore: string[];
  /** Files that differ from the output only in line endings, and stay so */
  ownLineEndings: string[];
}

function describeLegacyFactoryMigration(plan: LegacyFactoryMigrationPlan): string {
  if (plan.migration.migrated > 0) {
    return `migrate ${plan.migration.migrated} legacy Factory hook(s)`;
  }
  if (plan.migration.duplicates > 0) {
    return `remove ${plan.migration.duplicates} legacy Factory hook(s) already generated from @hooks`;
  }
  return 'remove legacy PromptScript-owned Factory hooks';
}

async function finishLegacyFactoryMigration(
  plan: LegacyFactoryMigrationPlan,
  outputRoot: string,
  dryRun: boolean | undefined,
  canonicalCreated: boolean
): Promise<void> {
  const action = describeLegacyFactoryMigration(plan);
  if (dryRun) {
    ConsoleOutput.dryRun(`Would ${action} from ${plan.settingsPath} to ${plan.hooksPath}`);
    return;
  }

  const content = JSON.stringify(plan.migration.legacy, null, 2) + '\n';
  const rewritten = await rewriteHookOutputIfUnchanged(
    plan.settingsPath,
    outputRoot,
    plan.expectedSettingsContent,
    content
  );
  if (!rewritten) {
    const canonicalContent = JSON.stringify(plan.migration.canonical, null, 2) + '\n';
    const rolledBack =
      canonicalCreated &&
      (await removeHookOutputIfUnchanged(plan.hooksPath, outputRoot, canonicalContent));
    throw new Error(
      `Legacy Factory settings changed during compilation. ` +
        (rolledBack
          ? 'The canonical migration output was rolled back. '
          : `Review ${plan.hooksPath} for a partial migration. `) +
        `Review ${plan.settingsPath} and rerun.`
    );
  }
  const canonicalContent = JSON.stringify(plan.migration.canonical, null, 2) + '\n';
  const canonicalVerified = await rewriteHookOutputIfUnchanged(
    plan.hooksPath,
    outputRoot,
    canonicalContent,
    canonicalContent
  );
  if (!canonicalVerified) {
    const settingsRestored = await rewriteHookOutputIfUnchanged(
      plan.settingsPath,
      outputRoot,
      content,
      plan.expectedSettingsContent
    );
    throw new Error(
      `Canonical Factory hooks changed during migration. ` +
        (settingsRestored
          ? 'The legacy settings were restored. '
          : `Review ${plan.settingsPath} for a partial migration. `) +
        `Review ${plan.hooksPath} and rerun.`
    );
  }
  // A settings file whose only content was the migrated hooks section carries no
  // user configuration, so an empty `{}` would be left behind for good.
  if (Object.keys(plan.migration.legacy).length === 0) {
    const removed = await removeHookOutputIfUnchanged(plan.settingsPath, outputRoot, content);
    if (removed) {
      ConsoleOutput.muted(`Removed empty legacy settings: ${plan.settingsPath}`);
    } else {
      ConsoleOutput.warning(
        `Left an empty ${plan.settingsPath} behind - remove it manually if it is not needed.`
      );
    }
  }
  ConsoleOutput.success(`${action[0]!.toUpperCase()}${action.slice(1)}`);
}

/**
 * Print compilation errors to console.
 */
function printErrors(errors: CompileResult['errors']): void {
  for (const err of errors) {
    ConsoleOutput.error(messageWithCode(err));
    if (err.location) {
      ConsoleOutput.muted(`at ${err.location.file}:${err.location.line}:${err.location.column}`);
    }
    if (err.suggestion) {
      ConsoleOutput.muted(`suggestion: ${err.suggestion}`);
    }
  }
}

interface ManifestSyncOptions {
  outputs: Map<string, FormatterOutput>;
  /** Absolute paths this run wrote */
  written: ReadonlySet<string>;
  /** Absolute paths of the skill files that had a marker before this run */
  markedBefore: ReadonlySet<string>;
  /** Project directory, which the hints are relative to */
  projectRoot: string;
  /** Absolute paths of the files that keep their own line endings */
  ownLineEndings: ReadonlySet<string>;
  /** Absolute paths the user chose not to overwrite */
  skipped: ReadonlySet<string>;
  /** Output paths where a file on disk replaced the injected skill in the plan */
  displacedSkills: ReadonlySet<string>;
  outputRoot: string;
  scope: ManifestScope;
  dryRun: boolean;
  /** Skill sources of this run */
  sources?: SkillSources;
  /** A resource-only run plans a part of the outputs, so it removes nothing */
  partial?: boolean;
  /** Write over a corrupt manifest */
  force?: boolean;
  /** An explicit --force permits removing an unmarked copy that could be a moved skill. */
  forceSkillRemoval?: boolean;
  /** An interactive compile can ask about unmarked copies before removing them. */
  confirmSkillRemoval?: (folders: readonly string[]) => Promise<boolean>;
  /** Unmarked copies which stay, as they can be the only files of a skill */
  keptCopies?: ReadonlySet<string>;
}

/**
 * Name the directories of skill copies that stay.
 *
 * @param directories - Skill directories, relative to the output directory
 * @param outputs - Planned outputs by path
 */
function warnOrphanedSkills(
  directories: readonly string[],
  outputs: ReadonlySet<string>,
  { outputRoot, projectRoot }: Pick<ManifestSyncOptions, 'outputRoot' | 'projectRoot'>,
  unconfirmed: readonly string[]
): void {
  if (directories.length === 0 && unconfirmed.length > 0) {
    ConsoleOutput.warning(ambiguousSkillRemovalWarning(unconfirmed));
  }
  for (const [index, directory] of directories.entries()) {
    const gone = `Kept ${resolve(outputRoot, directory)}: the file its SKILL.md was generated from is gone.`;
    const hint = relative(projectRoot, resolve(outputRoot, directory)).replaceAll('\\', '/');
    const advice = outputs.has(`${directory}/SKILL.md`)
      ? `${gone} SKILL.md has other content now, so delete only the other files if you do not need them.`
      : `${gone} Delete ${hint} if you do not need it.`;
    const otherCopies =
      index === 0 && unconfirmed.length > 0
        ? ` Unmarked copies also stay in ${unconfirmed.join(', ')}. Run prs compile --force to remove them.`
        : '';
    ConsoleOutput.warning(advice + otherCopies);
  }
}

function hasOtherFiles(directory: string, named: ReadonlySet<string>): boolean {
  if (!existsSync(directory)) return false;
  // No recursive `readdir`: Node 26 enters linked folders there
  return readdirSync(directory, { withFileTypes: true }).some((entry) => {
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? hasOtherFiles(path, named) : !named.has(path);
  });
}

/**
 * Name the directories of removed skills that still have files, which nothing lists.
 *
 * @param removed - Removed files
 * @param named - Kept files that have their own warning
 */
function warnFilesLeftOfSkills(removed: readonly string[], named: ReadonlySet<string>): void {
  for (const path of removed) {
    if (basename(path) === 'SKILL.md' && hasOtherFiles(dirname(path), named)) {
      ConsoleOutput.warning(
        `Kept files in ${dirname(path)}: the manifest does not list them. ` +
          'Delete them if you do not need them.'
      );
    }
  }
}

function isLink(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;
  } catch {
    return false;
  }
}

/** Whether two texts hold the same JSON, however it is laid out. */
function isSameJson(existing: string, content: string): boolean {
  try {
    return JSON.stringify(JSON.parse(existing)) === JSON.stringify(JSON.parse(content));
  } catch {
    return false;
  }
}

function unreadableManifestError(path: string): PSError {
  return new PSError(
    `${path} cannot be read. Check its permissions and that it is a file, or its records ` +
      'would be lost.',
    ErrorCode.INVALID_PATH
  );
}

/** Stop before a manifest which this release cannot read is written over. */
async function assertUsableManifest(outputRoot: string, force?: boolean): Promise<void> {
  const path = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  assertNoManifestProblem(path, await findManifestProblem(outputRoot), force);
}

function assertNoManifestProblem(
  path: string,
  problem: ManifestProblem | undefined,
  force?: boolean
): void {
  if (problem === 'newer') {
    throw new PSError(
      `${path} was written by a newer version of PromptScript. Update PromptScript.`,
      ErrorCode.INVALID_PATH
    );
  }
  if (problem === 'unreadable') {
    throw unreadableManifestError(path);
  }
  if (problem === 'corrupt' && !force) {
    throw new PSError(
      `${path} cannot be read, for example after a merge conflict. Take one side of the ` +
        'conflict, the same one for the generated files, then run prs compile. Without this file ' +
        'compile refuses changed JSON files and skill resources, as it cannot tell who wrote ' +
        'them. prs compile --force writes a new one, but it also overwrites every other file ' +
        'which compile would refuse.',
      ErrorCode.INVALID_PATH
    );
  }
}

/**
 * Stop before the first output is written when the manifest cannot be written after it. The
 * rename in {@link writeManifest} would replace a file which is read-only.
 */
async function assertWritableManifest(outputRoot: string): Promise<void> {
  const path = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  if (isLink(path)) return;
  try {
    await access(path, constants.W_OK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw new PSError(
      `${path} cannot be written, so compile could not record its files. Check its permissions.`,
      ErrorCode.INVALID_PATH
    );
  }
}

/** The manifest of the last run, and what this run does with it. */
async function openManifest(
  config: PromptScriptConfig,
  { output, force, build }: { output: string; force?: boolean; build?: string },
  configFile: string,
  outputs: Map<string, FormatterOutput>,
  { selectedTarget, partial }: { selectedTarget?: string; partial: boolean }
): Promise<{
  useManifest: boolean;
  scope: ManifestScope;
  previousManifest?: GeneratedManifest;
}> {
  const useManifest = keepsGeneratedManifest(config.output);
  if (useManifest) await assertUsableManifest(output, force);
  const project = manifestProject(output, configFile);
  const scope: ManifestScope = {
    ...(build !== undefined ? { build } : {}),
    ...(selectedTarget !== undefined ? { targets: new Set([selectedTarget]) } : {}),
    project,
    builds: Object.keys(config.builds ?? {}),
    partial,
  };
  // An existing manifest proves ownership even when this run does not write one,
  // for example right after markers change from none.
  const previousManifest = await readRecords(output, outputs, scope);
  return { useManifest, scope, previousManifest };
}

/**
 * Write the manifest when it changed. Returns its path when it is out of date, and
 * undefined when another run changed it since `existing` was read.
 */
async function writeManifest(
  files: GeneratedManifest['files'],
  previous: GeneratedManifest | undefined,
  existing: string | undefined,
  { outputRoot, dryRun }: ManifestSyncOptions
): Promise<string[] | undefined> {
  const manifestPath = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  const content = renderGeneratedManifest(files, previous?.merged);
  // A formatter of the project can lay the file out in another way, which is no change
  if (existing !== undefined && isSameJson(existing, content)) return [];
  if (dryRun) {
    ConsoleOutput.dryRun(`Would write: ${manifestPath}`);
    return [manifestPath];
  }
  if (isLink(manifestPath)) {
    ConsoleOutput.warning(`Skipped ${manifestPath}: it is a symbolic link.`);
    return [];
  }
  // A resource-only run can write no file, so the directory may not be there.
  await mkdir(outputRoot, { recursive: true });
  await assertWritableManifest(outputRoot);
  // A compile at the same time reads it without the lock, so it must never be half written
  const mode = existing === undefined ? 0o644 : (await stat(manifestPath)).mode & 0o777;
  const isCurrent = (): boolean => !isLink(manifestPath) && hasText(manifestPath, existing);
  if (!writeFileAtomic(manifestPath, content, mode, isCurrent)) return undefined;
  ConsoleOutput.success(manifestPath);
  return [];
}

function isMissing(error: unknown): boolean {
  return ['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '');
}

/** Whether a file still has a text, undefined for no file. False when it cannot be read. */
function hasText(path: string, text: string | undefined): boolean {
  try {
    return readFileSync(path, 'utf-8') === text;
  } catch (error) {
    return text === undefined && isMissing(error);
  }
}

/** On Windows a file cannot be read for a moment while another process replaces it. */
const MANIFEST_READ_DELAYS_MS = [50, 100, 200, 300, 400];

/** The text of the manifest, undefined only when there is none. */
async function readManifestText(path: string): Promise<string | undefined> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await readFile(path, 'utf-8');
    } catch (error) {
      if (isMissing(error)) return undefined;
      const pause = MANIFEST_READ_DELAYS_MS[attempt];
      if (pause === undefined) throw unreadableManifestError(path);
      await delay(pause);
    }
  }
}

/**
 * A save stops when both limits are reached. One restart takes a few milliseconds, so other
 * runs can change the manifest hundreds of times. A slow project gets its restarts too.
 */
const MAX_SAVE_MS = 5000;
const MIN_SAVE_RESTARTS = 5;

/**
 * Add the outputs of this run to the manifest on disk. A run which could not get the lock
 * does this at the same time as another one, so it starts again when the manifest changed
 * since it was read. Then the entries of the other run stay.
 *
 * @param planned - Entries which the search for stale files has seen, so only these can go
 */
async function saveManifest(
  options: ManifestSyncOptions,
  generated: readonly FormatterOutput[],
  scope: ManifestScope,
  kept: readonly string[],
  settled?: ReadonlySet<string>,
  planned?: ReadonlySet<string>
): Promise<string[]> {
  const { outputs, outputRoot } = options;
  const path = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  const end = performance.now() + MAX_SAVE_MS;
  for (let restarts = 0; ; restarts++) {
    if (restarts > MIN_SAVE_RESTARTS && performance.now() > end) {
      throw new PSError(
        `${path} was changed or in use all the time, so compile could not record its files. ` +
          'Run prs compile again when no other program uses it.',
        ErrorCode.INVALID_PATH
      );
    }
    // A dry run and a link are never written, so nothing can be lost there
    const isKept = options.dryRun || isLink(path);
    const existing = await (isKept ? readFileOrUndefined(path) : readManifestText(path));
    // Another run can have written it after the check at the start
    if (!isKept && existing !== undefined) {
      assertNoManifestProblem(path, manifestProblem(existing), options.force);
    }
    // From the same text, as a second read could fail and give no records
    const recorded = existing === undefined ? undefined : parseGeneratedManifest(existing);
    const previous = await recordsOf(recorded, outputRoot, outputs, options.scope);
    const facts = { ...options, settled };
    const added = planned
      ? Object.keys(previous?.files ?? {}).filter((file) => !planned.has(file))
      : [];
    const stay = [...kept, ...added];
    const files = await buildGeneratedManifest(previous, generated, outputRoot, scope, stay, facts);
    const drift = await writeManifest(files, previous, existing, options);
    if (drift !== undefined) return drift;
  }
}

/**
 * Record the files which a failed run wrote. Without it the next run would take
 * them for files which the user edited.
 */
async function recordWrittenFiles(options: ManifestSyncOptions): Promise<void> {
  const { outputs, skipped, written, outputRoot, scope, dryRun } = options;
  if (dryRun || written.size === 0) return;
  // No target is in the scope, so every other entry stays
  const none = { ...scope, targets: new Set<string>() };
  try {
    // Another compile at the same time can have written the other files
    const inPlace = await Promise.all(
      [...outputs.values()].map(async (output) => {
        const path = resolve(outputRoot, output.path);
        const isDone =
          !skipped.has(path) &&
          (written.has(path) || (await readFileOrUndefined(path)) === output.content);
        return isDone ? [output] : [];
      })
    );
    const generated = inPlace.flat();
    const settled = new Set(generated.map(({ path }) => resolve(outputRoot, path)));
    await withManifestLock(outputRoot, () => saveManifest(options, generated, none, [], settled));
  } catch {
    // The error which stopped the run is the one to show
  }
}

interface ManifestSyncResult {
  /** Files which are out of date and which compile updates or removes */
  drift: string[];
  /** Stale files which compile keeps, because they were edited */
  kept: string[];
  /** Folders of skills which are kept whole */
  skillFolders: string[];
  incomplete: boolean;
}

/** {@link applyManifest}, one run at a time. A dry run changes nothing, so it needs no lock. */
async function syncGeneratedManifest(
  options: ManifestSyncOptions,
  approved?: ReadonlySet<string>
): Promise<ManifestSyncResult> {
  if (options.dryRun) return applyManifest(options);
  return withManifestLock(options.outputRoot, () => applyManifest(options, approved));
}

/** Ask about the current candidates before serializing manifest changes. */
async function confirmPendingSkillRemoval({
  confirmSkillRemoval,
  forceSkillRemoval,
  partial,
  outputs,
  outputRoot,
  scope,
  sources,
}: ManifestSyncOptions): Promise<ReadonlySet<string> | undefined> {
  if (!confirmSkillRemoval || forceSkillRemoval || partial) return undefined;
  const previous = await readRecords(outputRoot, outputs, scope);
  const found = await findStaleManifestFiles(
    previous,
    new Set(outputs.keys()),
    outputRoot,
    scope,
    sources
  );
  const { ambiguous } = withoutFilesBelowLinks(found, outputRoot);
  if (!ambiguous || !(await confirmSkillRemoval(ambiguous.folders))) return undefined;
  return new Set(ambiguous.files.map((path) => approvalKey(previous, path)));
}

/** A file as the question showed it: another content needs another answer. */
function approvalKey(manifest: GeneratedManifest | undefined, path: string): string {
  return `${path}:${manifest?.files[path]?.sha256}`;
}

/** Use the fresh manifest's candidates so only the still-unedited, approved copies can go. */
function removableManifestFiles(
  { unchanged, ambiguous }: StaleManifestFiles,
  force: boolean | undefined,
  manifest: GeneratedManifest | undefined,
  approved?: ReadonlySet<string>
): { files: string[]; unconfirmed: string[] } {
  if (!ambiguous) return { files: unchanged, unconfirmed: [] };
  if (force) return { files: [...unchanged, ...ambiguous.files], unconfirmed: [] };
  const unconfirmed = ambiguous.folders.filter((folder) =>
    ambiguous.files.some(
      (path) => path.startsWith(folder) && !approved?.has(approvalKey(manifest, path))
    )
  );
  const confirmed = ambiguous.files.filter(
    (path) => !unconfirmed.some((folder) => path.startsWith(folder))
  );
  return { files: [...unchanged, ...confirmed], unconfirmed };
}

/**
 * Remove generated files the manifest lists but this run no longer produces,
 * then write the new manifest. In dry-run mode nothing changes and the result
 * lists what would.
 */
async function applyManifest(
  options: ManifestSyncOptions,
  approved?: ReadonlySet<string>
): Promise<ManifestSyncResult> {
  const { outputs, skipped, outputRoot, scope, dryRun } = options;
  // Another config or build can have written its entries since this run started
  const previous = await readRecords(outputRoot, outputs, scope);
  const drift: string[] = [];
  // No target is in the scope of a partial run, so it keeps every entry it did not write.
  const covered = options.partial ? { ...scope, targets: new Set<string>() } : scope;
  const plannedPaths = new Set(outputs.keys());
  const found = await findStaleManifestFiles(
    previous,
    plannedPaths,
    outputRoot,
    covered,
    options.sources
  );
  // The files below a link belong to another place, so their records go
  for (const path of staleFilesBelowLinks(found, outputRoot)) {
    ConsoleOutput.info(describeFileBelowLink(resolve(outputRoot, path)));
  }
  const stale = withoutFilesBelowLinks(found, outputRoot);
  const { files: removable, unconfirmed } = removableManifestFiles(
    stale,
    options.forceSkillRemoval,
    previous,
    approved
  );
  const removal = await removeStaleGeneratedFiles(withRecordedHashes(previous, removable), {
    outputRoot,
    dryRun,
  });
  for (const removedPath of removal.removed) {
    drift.push(removedPath);
    if (dryRun) {
      ConsoleOutput.dryRun(`Would remove stale generated file: ${removedPath}`);
    } else {
      ConsoleOutput.muted(`Removed stale generated file: ${removedPath}`);
    }
  }
  for (const removedDirectory of removal.removedDirectories) {
    ConsoleOutput.muted(`Removed empty directory: ${removedDirectory}`);
  }
  warnOrphanedSkills(stale.orphaned ?? [], plannedPaths, options, unconfirmed);
  // A dry run removes nothing, so the files are still there.
  if (!dryRun) {
    const named = new Set(stale.edited.map((path) => resolve(outputRoot, path)));
    warnFilesLeftOfSkills(removal.removed, named);
  }
  const skillFolders = stale.skillFolders ?? [];
  for (const path of stale.edited) {
    const absolutePath = resolve(outputRoot, path);
    const isInSkill = skillFolders.some((folder) => path.startsWith(folder));
    const reason = isInSkill ? 'it is in a skill which was changed' : 'it was edited';
    ConsoleOutput.warning(
      `Kept stale generated file ${absolutePath}: ${reason} after it was generated. Delete it by hand if it is not needed.`
    );
  }
  if (removal.unresolvedSelfInvocation) {
    ConsoleOutput.warn(
      'Stale generated files were kept: this runtime cannot safely re-execute the CLI.'
    );
  }

  // Stale files that are still there stay listed, so the next run sees them again.
  const removedPaths = new Set(removal.removed);
  const kept = [
    ...stale.edited,
    ...(stale.goneSkillFiles ?? []),
    ...(stale.changed ?? []),
    ...[...stale.unchanged, ...(stale.ambiguous?.files ?? [])].filter(
      (path) => !removedPaths.has(resolve(outputRoot, path))
    ),
  ];
  // A file the user chose to keep is theirs, so it never goes into the manifest.
  const listed = [...outputs.values()].filter(
    (output) => !skipped.has(resolve(outputRoot, output.path))
  );
  // A dry run wrote nothing, so the disk still has the old content
  const settled = dryRun ? undefined : options.written;
  const planned = new Set(Object.keys(previous?.files ?? {}));
  // A changed skill needs the same record, or an earlier release removes its unchanged files
  const keptCopies = new Set(
    [...(stale.ambiguous?.files ?? []), ...(stale.changed ?? [])].filter(
      (path) => !removedPaths.has(resolve(outputRoot, path))
    )
  );
  drift.push(
    ...(await saveManifest({ ...options, keptCopies }, listed, covered, kept, settled, planned))
  );
  return {
    drift,
    kept: stale.edited.map((path) => resolve(outputRoot, path)),
    skillFolders: skillFolders.map((folder) => resolve(outputRoot, folder)),
    incomplete: removal.unresolvedSelfInvocation === true,
  };
}

/** Say what `--check` found and what helps. Returns whether all files are up to date. */
function reportCheck(
  drift: readonly string[],
  keptFiles: readonly string[],
  skillFolders: readonly string[],
  changedLinks: readonly string[],
  { conflicts, unprovable }: WriteResult
): boolean {
  const outdated = new Set(drift);
  // The cleanup of a managed directory removes a file which differs only in CRLF line endings
  const kept = keptFiles.filter((path) => !outdated.has(path));
  if (outdated.size === 0 && kept.length === 0 && changedLinks.length === 0) {
    ConsoleOutput.success('Generated files are up to date');
    return true;
  }
  if (outdated.size > 0) {
    ConsoleOutput.error(
      `${outdated.size} generated file(s) out of date. Run prs compile to update them.`
    );
  }
  if (conflicts.length > 0) {
    const json = unprovable.length > 0 ? ` ${jsonNote(unprovable)}` : '';
    ConsoleOutput.error(`${formatKeptFilesHint(conflicts.length)}${json}`);
  }
  if (kept.length > 0) {
    ConsoleOutput.error(formatEditedStaleHint(kept.length));
  }
  // Not for other files: a cleanup deletes a marked file which comes back without a record
  if (skillFolders.length > 0) {
    ConsoleOutput.error(
      `To keep a skill where it is, move its folder away, run prs compile and move it back: ` +
        skillFolders.join(', ')
    );
  }
  if (changedLinks.length > 0) ConsoleOutput.error(describeChangedLinkedSkills(changedLinks));
  process.exitCode = 1;
  return false;
}

/** What decides whether an existing file may be overwritten. */
interface WriteOwnership {
  /** Marker mode, which decides how files are compared */
  markers?: MarkerMode;
  /** The run writes the generated files manifest */
  keepsManifest?: boolean;
  /** Generated files manifest from the previous run */
  manifest?: GeneratedManifest;
  /** The same manifest with all its entries, before replaced sources are dropped */
  recorded?: GeneratedManifest;
  /** SKILL.md files which an `@extend` appends a text to, never written */
  appendedSources?: readonly string[];
  /** Only a grok target without a `version` writes the Claude files, see {@link isGrokWithoutVersion} */
  grokWithoutVersion?: boolean;
  /** Settings files which another build of the config can write too */
  sharedSettings?: ReadonlySet<string>;
  /** Skill folders which are links, nothing is written there */
  linkedSkills?: LinkedSkills;
  /** Shared by the builds of one --check --all-builds run */
  sharedCheck?: SharedBuildCheck;
  /** Manifest scope of this run */
  scope?: ManifestScope;
  installedSkills?: InstalledSkills;
  /**
   * Copies which can be files of the user. Only --force and an answer which names the file
   * replace them, not `output.overwrite` and not "all".
   */
  recovered?: ReadonlySet<string>;
}

/** Collects the outputs of all builds, to verify files that several of them share. */
interface SharedBuildCheck {
  builds: ReadonlySet<string>;
  outputs: Map<string, { build: string; output: FormatterOutput; content: string }[]>;
  pending: { path: string; others: ReadonlySet<string> }[];
}

const NO_RECORD_NOTE = ` (no record of it in ${GENERATED_MANIFEST_FILE})`;
const EDITED_NOTE = ` (changed after its record in ${GENERATED_MANIFEST_FILE})`;

/** The path comes from the manifest, so it must not rewrite the terminal. */
function goneNote(source: string | undefined): string {
  const original = ['its original', source && stripControlCharacters(source)]
    .filter(Boolean)
    .join(' ');
  return ` (${original} is gone, so it can be your own file)`;
}

/** Why JSON files without a record are not overwritten, and the way out. */
function jsonNote(files: readonly string[]): string {
  return (
    'JSON files cannot carry a marker, so with `output.manifest: false` PromptScript cannot ' +
    `tell if it generated: ${files.join(', ')}. For each one it did, save the edits you made ` +
    'to it, remove `output.manifest: false`, delete it and run prs compile.'
  );
}

/** Why grok wants to write a file of Claude, and how to keep the file. */
const GROK_DEFAULT_NOTE =
  'The grok target has no `version`, and since 2.0 the default `full` also writes the Claude ' +
  'files, such as CLAUDE.md. To keep your own files, set `version: simple` for grok.';

/**
 * Whether only the default version of grok writes the Claude files. With a claude target next
 * to it another version of grok changes nothing.
 */
function isGrokWithoutVersion(
  targets: readonly { name: string; config?: TargetConfig }[]
): boolean {
  return (
    targets.some(({ name, config }) => name === 'grok' && config?.version === undefined) &&
    !targets.some(({ name }) => name === 'claude')
  );
}

/** Name the hooks which go out of a file. One of them can be a guard, so it never goes silently. */
function reportDroppedHooks(path: string, names: readonly string[], dryRun?: boolean): void {
  if (names.length === 0) return;
  const text = `hooks from ${path}: ${names.join(', ')}`;
  if (dryRun) {
    ConsoleOutput.dryRun(`Would remove ${text}`);
  } else {
    ConsoleOutput.muted(`Removed ${text}`);
  }
}

/** The error of files that are not overwritten without --force, with the reason. */
function overwriteRefusal(
  files: readonly string[],
  unrecorded: ReadonlySet<string>,
  notes: ReadonlyMap<string, ReadonlySet<string>>,
  unprovable: ReadonlySet<string>,
  edited: ReadonlySet<string>,
  gone: ReadonlyMap<string, string>,
  unreadable: ReadonlyMap<string, string>
): Error {
  const fileList = files
    .map((file) => {
      const record = unrecorded.has(file) ? NO_RECORD_NOTE : '';
      const edit = edited.has(file) ? EDITED_NOTE : '';
      return `  - ${file}${record}${edit}${gone.get(file) ?? ''}${unreadable.get(file) ?? ''}`;
    })
    .join('\n');
  const reason = files.some((file) => unrecorded.has(file))
    ? '\n\nWithout a record PromptScript cannot tell your edit from an older output. ' +
      'This happens at the first compile with the manifest, or after it was lost. Save your edits first.'
    : '';
  // One reason can hold for several files, and one file can have several reasons
  const reasons = new Set(files.flatMap((file) => [...(notes.get(file) ?? [])]));
  const why = [...reasons].map((note) => `\n\n${note}`).join('');
  const named = files.filter((file) => unprovable.has(file));
  const json = named.length > 0 ? `\n\n${jsonNote(named)}` : '';
  // A file without a record may well be our own output, so the heading must not deny it
  const maybeOwn = files.some(
    (file) => unprovable.has(file) || unrecorded.has(file) || edited.has(file) || gone.has(file)
  );
  const what = maybeOwn ? 'these files' : 'files not generated by PromptScript';
  return new Error(
    `Cannot overwrite ${what} in non-interactive mode:\n${fileList}${reason}${why}${json}\n\nUse --force to overwrite these files.`
  );
}

/**
 * Stop the run before anything is written when a settings file of the user
 * cannot be merged. `--force` does not change this.
 */
async function refuseUnmergeableSettings(
  outputs: readonly FormatterOutput[],
  outputRoot: string,
  header: string | undefined
): Promise<void> {
  for (const output of outputs) {
    const existing = await readFileOrUndefined(resolve(outputRoot, output.path));
    if (existing === undefined) continue;
    // The same repaired text as the write merges
    const repaired = withoutInjectedHeader(output.path, existing, header);
    mergePromptScriptHookOutput(output.path, repaired, output.content);
  }
}

const CLAUDE_SETTINGS_PATH = '.claude/settings.json';

type CompileTarget = { name: string; config?: TargetConfig };

/** Whether a target writes `permissions` to the Claude settings file. Only its full version does. */
function writesPermissions({ name, config }: CompileTarget): boolean {
  return (
    name === 'claude' &&
    config?.version !== 'simple' &&
    config?.version !== 'multifile' &&
    config?.settings?.permissions !== undefined
  );
}

/** The targets of a list, none for a list which cannot be read. */
function readableTargets(targets: unknown): CompileTarget[] {
  try {
    return parseTargetEntries(targets);
  } catch {
    // The error belongs to a build which does not run now
    return [];
  }
}

/** The `allow` rules of each Claude target of the config, also of builds which do not run now. */
function configuredAllowRules(config: PromptScriptConfig): string[] {
  const builds = Object.values(config.builds ?? {}).map((build) => build.targets);
  return [config.targets, ...builds]
    .flatMap(readableTargets)
    .filter(({ name }) => name === 'claude')
    .flatMap((target) => target.config?.settings?.permissions?.allow ?? []);
}

/**
 * Name the `allow` rules of a settings file which the config does not have. A rule
 * which was taken out of the config is still given, and compile cannot tell it
 * from a rule of the user.
 */
async function noteKeptAllowRules(
  configured: readonly string[],
  outputRoot: string,
  configName: string
): Promise<void> {
  const existing = await readFileOrUndefined(resolve(outputRoot, CLAUDE_SETTINGS_PATH));
  if (existing === undefined) return;
  const rules = findKeptAllowRules(existing, configured);
  if (rules.length === 0) return;
  // A rule can hold a URL with credentials, and the note goes into CI logs
  const names = rules
    .slice(0, 3)
    .map((rule) => redactUrl(stripControlCharacters(rule)))
    .join(', ');
  const more = rules.length > 3 ? ` and ${rules.length - 3} more` : '';
  const kept = rules.length === 1 ? '1 allow rule' : `${rules.length} allow rules`;
  ConsoleOutput.info(
    `Kept ${kept} of ${CLAUDE_SETTINGS_PATH} which ${rules.length === 1 ? 'is' : 'are'} not in ${configName}: ${names}${more}`
  );
}

function createWriteResult(): WriteResult {
  return {
    written: [],
    modeOnly: [],
    created: [],
    skipped: [],
    linked: [],
    installed: [],
    unchanged: [],
    accepted: new Map(),
    conflicts: [],
    merged: [],
    unprovable: [],
    markedBefore: [],
    ownLineEndings: [],
  };
}

/**
 * Write output files to disk or show dry-run preview.
 * Handles overwrite protection for user files.
 *
 * @param result - Filled while the files are written, so it is right after an error too
 */
async function writeOutputs(
  outputs: Map<string, FormatterOutput>,
  options: CompileOptions,
  config: PromptScriptConfig,
  services: CliServices,
  ownership: WriteOwnership,
  result: WriteResult
): Promise<void> {
  let overwriteAll = false;
  const conflicts: string[] = [];
  const targetErrors: string[] = [];
  // `outputs` is produced from the finalized plan, so it already carries every
  // planned path and its write settings.
  // A linked skill folder is left out before the checks, so nothing below can write there.
  const linkedSkills = ownership.linkedSkills ?? new Map<string, string>();
  let plannedOutputs = [...outputs.values()].filter((output) => {
    if (!isInLinkedSkill(output.path, linkedSkills)) return true;
    result.linked.push(output);
    return false;
  });
  for (const line of describeLinkedSkills(linkedSkills)) ConsoleOutput.info(line);
  const skillResources = collectSkillResourcePaths(outputs.keys());
  const sameContent = (output: FormatterOutput, existing: string, desired: string): boolean =>
    isSameOutput(output, existing, desired, {
      markers: ownership.markers,
      resource: skillResources.has(output.path),
      isOwned: () => isOwned(output.path, existing),
    });
  // A run that keeps the manifest takes a resource for its own only when listed.
  const unrecorded = new Set<string>();
  // Why a file is in the way, by path
  const notes = new Map<string, Set<string>>();
  const addNote = (outputPath: string, note: string): void => {
    notes.set(outputPath, (notes.get(outputPath) ?? new Set<string>()).add(note));
  };
  // All reasons of a file, for the question about it
  const noteReasons = (
    outputPath: string,
    existing: string | undefined,
    planned: string
  ): string => {
    if (isCodexConfigPath(outputPath)) {
      addNote(outputPath, codexConfigNote(outputPath, existing ?? '', planned));
    }
    return [...(notes.get(outputPath) ?? [])].map((note) => `\n${note}`).join('');
  };
  // JSON files without a record. Hook files never get one, they hold settings of the user.
  const unprovable = new Set<string>();
  // Listed files which have other content now
  const edited = new Set<string>();
  // Merged settings files which could not be read, with what --force does to them.
  const unreadable = new Map<string, string>();
  // Recovered files, with the original which is gone
  const gone = new Map<string, string>();
  const noteRecord = (
    output: FormatterOutput,
    outputPath: string,
    existing: string | undefined
  ): string => {
    const problem =
      (existing === undefined ? undefined : unreadableMergeNote(output.path, existing)) ?? '';
    if (problem) unreadable.set(outputPath, problem);
    if (ownership.grokWithoutVersion && output.target === 'grok' && output.path !== 'AGENTS.md') {
      // A Claude file which only the default version of grok writes
      addNote(outputPath, GROK_DEFAULT_NOTE);
    }
    const entry = ownership.recorded?.files[output.path];
    if (ownership.recovered?.has(output.path)) {
      gone.set(outputPath, goneNote(entry?.movedFrom ?? entry?.source));
    }
    const known = (gone.get(outputPath) ?? '') + problem;
    // A recovered record is only for the cleanup, so the file counts as one without a record
    const listed = entry !== undefined && !entry.recovered;
    const json = output.path.endsWith('.json') && !isHookOutputPath(output.path);
    if (json && !listed && !ownership.keepsManifest) unprovable.add(outputPath);
    // Neither a skill resource nor a JSON file has a marker, only the manifest knows them
    if (!ownership.keepsManifest || !(json || skillResources.has(output.path))) return known;
    (listed ? edited : unrecorded).add(outputPath);
    return (listed ? EDITED_NOTE : NO_RECORD_NOTE) + known;
  };

  // Pre-flight: a target `output` comes from the config file, so a checked-in
  // path may point anywhere the user can write. Reject the whole run before
  // writing anything rather than planting files outside the output directory.
  const outputRoot = options.output ?? process.cwd();
  const isOwned = await createOwnershipCheck(
    outputs,
    outputRoot,
    ownership.manifest,
    ownership.keepsManifest,
    config.output,
    linkedSkills
  );
  const escaping = plannedOutputs
    .flatMap((output) => [
      validateOutputPath(output.path, outputRoot),
      validateWritePathSymlinks(output.path, outputRoot),
    ])
    .filter((message): message is string => message !== undefined);
  if (escaping.length > 0) {
    throw new PSError(
      `Refusing to write outside the output directory:\n${escaping.map((m) => `  - ${m}`).join('\n')}`,
      ErrorCode.INVALID_PATH
    );
  }

  await assertNoGrownSkills(
    plannedOutputs,
    outputRoot,
    ownership.appendedSources ?? [],
    ownership.markers
  );

  // Left out after the check above, which also speaks of a SKILL.md that is not written
  plannedOutputs = plannedOutputs.filter((output) => {
    if (!ownership.installedSkills?.includes(output.path)) return true;
    result.installed.push(output);
    return false;
  });

  await refuseUnmergeableSettings(plannedOutputs, outputRoot, config.output?.header);

  // Pre-flight: user-level personal files are never compiler output. A
  // global output root (for example --output "$HOME") must not clobber the
  // personal overrides the target tools document as user-owned.
  const protectedHits = plannedOutputs
    .map((output) => describeProtectedUserFile(resolve(outputRoot, output.path)))
    .filter((hit): hit is NonNullable<typeof hit> => hit !== undefined);
  if (protectedHits.length > 0) {
    const protectedList = protectedHits
      .map((hit) => `  - ${hit.displayPath} (${hit.reason})`)
      .join('\n');
    throw new PSError(
      `Refusing to write protected personal file(s):\n${protectedList}\n\nPersonal override files are never compiler output. Use --resources to install generated agent and skill directories only.`,
      ErrorCode.INVALID_PATH
    );
  }

  // Pre-flight: in non-interactive mode without --force, detect every
  // ownership conflict before writing anything so a refused overwrite cannot
  // leave a half-written set of outputs behind. The in-loop conflict handling
  // below stays as a backstop against files changed after this check.
  if (!options.dryRun && !options.force && !isTTY()) {
    const preflightConflicts: string[] = [];
    for (const output of plannedOutputs) {
      const outputPath = options.output
        ? resolve(options.output, output.path)
        : resolve(output.path);
      if (!existsSync(outputPath)) continue;
      const existingContent = await readFileOrUndefined(outputPath);
      const contentMatches =
        existingContent !== undefined && sameContent(output, existingContent, output.content);
      if (contentMatches) continue;
      const existingHookOutputOwned =
        existingContent !== undefined &&
        isPromptScriptOwnedHookOutput(output.path, existingContent);
      const migratedCodexContent =
        existingContent === undefined
          ? undefined
          : migrateCodexConfig(output.path, existingContent, output.content);
      const mergedHookContent =
        existingContent === undefined || existingHookOutputOwned
          ? undefined
          : (mergePromptScriptHookOutput(
              output.path,
              withoutInjectedHeader(output.path, existingContent, config.output?.header),
              output.content
            ) ?? migratedCodexContent);
      if (mergedHookContent !== undefined || existingHookOutputOwned) continue;
      const isRecovered = ownership.recovered?.has(output.path) === true;
      if (!isRecovered && existingContent !== undefined && isOwned(output.path, existingContent)) {
        continue;
      }
      noteRecord(output, outputPath, existingContent);
      noteReasons(outputPath, existingContent, output.content);
      preflightConflicts.push(outputPath);
    }
    if (preflightConflicts.length > 0) {
      throw overwriteRefusal(
        preflightConflicts,
        unrecorded,
        notes,
        unprovable,
        edited,
        gone,
        unreadable
      );
    }
  }

  // Another compile of the same project may have written the file since this run read it.
  // Nothing is left to do then, so the refused write is not an error.
  async function writtenByAnotherRun(
    output: FormatterOutput,
    outputPath: string,
    content: string,
    // A run which was only updating the mode gets no ownership of the file
    modeOnly = false
  ): Promise<boolean> {
    const outputRoot = options.output ? resolve(options.output) : process.cwd();
    // A folder can have become a link since this run checked the path
    if (validateWritePathSymlinks(output.path, outputRoot) !== undefined) return false;
    if (!lstatSync(outputPath, { throwIfNoEntry: false })?.isFile()) return false;
    const current = await readFileOrUndefined(outputPath);
    if (current === undefined || !sameContent(output, current, content)) return false;
    if (
      isExecutableBitDrift(output.mode, outputPath) &&
      (!output.modeAdvisory || Boolean((output.mode ?? 0) & 0o111))
    )
      return false;
    ConsoleOutput.unchanged(outputPath);
    result.unchanged.push(outputPath);
    // The manifest takes the hash of what is on disk, which can carry another timestamp
    if (!modeOnly) result.accepted.set(outputPath, current);
    return true;
  }

  async function safeOverwrite(
    output: FormatterOutput,
    outputPath: string,
    existingContent: string | undefined,
    content: string
  ): Promise<boolean> {
    const outputRoot = options.output ? resolve(options.output) : process.cwd();
    if (ownership.keepsManifest) await assertWritableManifest(outputRoot);
    const rewritten =
      existingContent !== undefined &&
      (await rewriteHookOutputIfUnchanged(
        outputPath,
        outputRoot,
        existingContent,
        content,
        output.modeAdvisory && !((output.mode ?? 0) & 0o111) ? undefined : output.mode
      ));
    if (!rewritten) {
      if (await writtenByAnotherRun(output, outputPath, content)) return false;
      const msg =
        existingContent === undefined
          ? `Skipped '${outputPath}' because it exists but could not be read.`
          : isHookOutputPath(output.path)
            ? `Skipped '${outputPath}' because it changed while PromptScript was writing hooks.`
            : `Skipped '${outputPath}' because it changed or became unsafe while PromptScript was writing it.`;
      targetErrors.push(msg);
      ConsoleOutput.error(msg);
      return false;
    }
    reportDroppedHooks(outputPath, getDroppedHookNames(output.path, existingContent, content));
    return true;
  }

  async function safeCreate(
    output: FormatterOutput,
    outputPath: string,
    content: string
  ): Promise<boolean> {
    const outputRoot = options.output ? resolve(options.output) : process.cwd();
    if (ownership.keepsManifest) await assertWritableManifest(outputRoot);
    const created = await createHookOutputSafely(outputPath, outputRoot, content, output.mode);
    if (!created) {
      if (await writtenByAnotherRun(output, outputPath, content)) return false;
      const msg = `Skipped '${outputPath}' because its output path was not safe to create.`;
      targetErrors.push(msg);
      ConsoleOutput.error(msg);
    }
    return created;
  }

  for (const output of plannedOutputs) {
    const outputPath = options.output ? resolve(options.output, output.path) : resolve(output.path);

    // Check if file exists
    const fileExists = existsSync(outputPath);
    const existingContent = fileExists ? await readFileOrUndefined(outputPath) : undefined;
    // Force replaces the whole file, with the settings of the user in it
    const migratedCodexContent =
      existingContent === undefined || options.force
        ? undefined
        : migrateCodexConfig(output.path, existingContent, output.content);
    const mergedHookContent =
      existingContent === undefined ||
      replacesHookOutput(output, existingContent, ownership.sharedSettings?.has(output.path))
        ? undefined
        : (mergePromptScriptHookOutput(
            output.path,
            withoutInjectedHeader(output.path, existingContent, config.output?.header),
            output.content,
            ownership.sharedSettings?.has(output.path)
          ) ?? migratedCodexContent);
    const desiredContent =
      existingContent === undefined ? output.content : (mergedHookContent ?? output.content);
    if (isCodexConfigPath(output.path) && desiredContent !== output.content) {
      result.merged.push(outputPath);
    }
    if (
      output.path.endsWith('/SKILL.md') &&
      existingContent !== undefined &&
      isMarkedOutput(output.path, existingContent, linkedSkills)
    ) {
      result.markedBefore.push(outputPath);
    }

    // A file is up to date when it differs from the new output only by the
    // marker time. Rewriting such a file would change nothing else, so it is
    // skipped in every mode, including --force.
    const isSame =
      existingContent !== undefined && sameContent(output, existingContent, desiredContent);
    // Git can change the line endings of a committed file, which no compile can settle for --check
    const normalMatches =
      isSame ||
      (options.check === true &&
        existingContent !== undefined &&
        !existingContent.includes('\0') &&
        sameContent(output, withLf(existingContent), withLf(desiredContent)));
    const sharedCheck = ownership.sharedCheck;
    const build = ownership.scope?.build;
    let sharedMatches = false;
    if (sharedCheck && build !== undefined) {
      const list = sharedCheck.outputs.get(outputPath) ?? [];
      list.push({ build, output, content: desiredContent });
      sharedCheck.outputs.set(outputPath, list);
      const entry = ownership.recorded?.files[output.path];
      if (
        !normalMatches &&
        existingContent !== undefined &&
        entry &&
        !skillResources.has(output.path) &&
        differsOnlyInMarkerProvenance(output, existingContent, desiredContent, ownership.markers)
      ) {
        const users = [entry, ...(entry.also ?? [])].filter(
          (user) => user.project === ownership.scope?.project
        );
        const others = new Set(
          users.flatMap((user) =>
            user.build !== undefined && user.build !== build && sharedCheck.builds.has(user.build)
              ? [user.build]
              : []
          )
        );
        if (users.some((user) => user.build === build) && others.size > 0) {
          // Verified against the other builds once all of them have been checked.
          sharedCheck.pending.push({ path: outputPath, others });
          sharedMatches = true;
        }
      }
    }
    const contentMatches = normalMatches || (existingContent !== undefined && sharedMatches);
    const rawModeDrift = contentMatches && isExecutableBitDrift(output.mode, outputPath);
    if (rawModeDrift && output.modeAdvisory && (options.check || !((output.mode ?? 0) & 0o111))) {
      ConsoleOutput.warning(`Executable bit differs (advisory): ${outputPath}`);
    }
    const isRecovered = ownership.recovered?.has(output.path) === true;
    if (rawModeDrift && isRecovered) {
      ConsoleOutput.warning(`Kept the mode of ${outputPath}: it can be your own file.`);
    }
    const modeDrift =
      rawModeDrift &&
      !isRecovered &&
      (!output.modeAdvisory || (!options.check && Boolean((output.mode ?? 0) & 0o111)));
    const keepsLineEndings =
      isSame &&
      existingContent !== desiredContent &&
      differsInLineEndingsOnly(existingContent, desiredContent);
    if (keepsLineEndings) result.ownLineEndings.push(outputPath);

    if (options.dryRun) {
      // In dry-run mode, show what would happen
      if (!fileExists) {
        ConsoleOutput.dryRun(`Would write: ${outputPath}`);
        result.written.push(outputPath);
      } else if (modeDrift) {
        ConsoleOutput.dryRun(`Would update mode: ${outputPath}`);
        result.written.push(outputPath);
        result.modeOnly.push(outputPath);
      } else if (contentMatches) {
        ConsoleOutput.dryRun(`Unchanged: ${outputPath}`);
        (rawModeDrift && isRecovered ? result.skipped : result.unchanged).push(outputPath);
      } else if (
        existingContent !== undefined &&
        !isRecovered &&
        (options.force || mergedHookContent !== undefined || isOwned(output.path, existingContent))
      ) {
        ConsoleOutput.dryRun(`Would overwrite: ${outputPath}`);
        const names = getDroppedHookNames(output.path, existingContent, desiredContent);
        reportDroppedHooks(outputPath, names, true);
        result.written.push(outputPath);
      } else {
        const conflictNote = noteRecord(output, outputPath, existingContent);
        const reason = unprovable.has(outputPath) ? CANNOT_TELL : 'not generated by PromptScript';
        const note = conflictNote || ` (${reason})`;
        ConsoleOutput.warning(`Would conflict: ${outputPath}${note}`);
        result.written.push(outputPath);
        result.conflicts.push(outputPath);
        if (unprovable.has(outputPath)) result.unprovable.push(outputPath);
      }
      continue;
    }

    // File doesn't exist - write normally
    if (!fileExists) {
      if (await safeCreate(output, outputPath, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
        result.created.push(outputPath);
      }
      continue;
    }

    // Nothing but the marker time would change - keep the file (and its timestamp)
    if (contentMatches) {
      if (!modeDrift) {
        ConsoleOutput.unchanged(outputPath);
        // A kept mode keeps the record, or the next compile changes it
        (rawModeDrift && isRecovered ? result.skipped : result.unchanged).push(outputPath);
        continue;
      }
      const modeUpdated = await rewriteHookOutputIfUnchanged(
        outputPath,
        options.output ? resolve(options.output) : process.cwd(),
        existingContent,
        existingContent,
        output.modeAdvisory && !((output.mode ?? 0) & 0o111) ? undefined : output.mode
      );
      if (modeUpdated) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
        result.modeOnly.push(outputPath);
      } else if (!(await writtenByAnotherRun(output, outputPath, existingContent, true))) {
        const msg = `Skipped '${outputPath}' because it changed or became unsafe while PromptScript was updating its mode.`;
        targetErrors.push(msg);
        ConsoleOutput.error(msg);
      }
      continue;
    }

    if (mergedHookContent !== undefined) {
      if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
      }
      continue;
    }

    // File exists - check if it was generated by PromptScript
    if (!isRecovered && existingContent !== undefined && isOwned(output.path, existingContent)) {
      // Content changed - write with new marker
      if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
      }
      continue;
    }

    // Content differs or can't be read — could be a resource file we wrote before
    // or a user-created file (needs protection). Check for --force flag or overwriteAll.
    // `options.force` is here `output.overwrite`: --force leaves no file protected
    if (isRecovered && options.force) {
      ConsoleOutput.warning(
        `Kept ${output.path}: it can be your own file, as its original is gone. ` +
          '`output.overwrite` does not replace it, prs compile --force does.'
      );
      result.skipped.push(outputPath);
      continue;
    }

    if (!isRecovered && (options.force || overwriteAll)) {
      if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
      }
      continue;
    }

    // Check if we're in an interactive terminal
    if (!isTTY()) {
      // Non-interactive mode - collect conflicts for error
      noteRecord(output, outputPath, existingContent);
      noteReasons(outputPath, existingContent, output.content);
      conflicts.push(outputPath);
      continue;
    }

    // Interactive mode - prompt user
    const note =
      noteRecord(output, outputPath, existingContent) +
      noteReasons(outputPath, existingContent, output.content);
    const response = await promptForOverwrite(
      outputPath,
      note,
      services,
      unprovable.has(outputPath)
    );

    switch (response) {
      case 'yes':
        if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
          ConsoleOutput.success(outputPath);
          result.written.push(outputPath);
        }
        break;
      case 'no':
        ConsoleOutput.skipped(outputPath);
        result.skipped.push(outputPath);
        break;
      case 'all':
        overwriteAll = true;
        if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
          ConsoleOutput.success(outputPath);
          result.written.push(outputPath);
        }
        break;
    }
  }

  if (options.dryRun && [...notes.values()].some((reasons) => reasons.has(GROK_DEFAULT_NOTE))) {
    ConsoleOutput.info(GROK_DEFAULT_NOTE);
  }

  if (!options.dryRun) await fixSkillFileCase([...result.written, ...result.unchanged]);

  // If there were target-level filesystem errors, fail
  if (targetErrors.length > 0) {
    throw new Error(
      `Some targets failed to write output:\n${targetErrors.map((e) => `  - ${e}`).join('\n')}`
    );
  }

  // If there were conflicts in non-interactive mode, fail with error
  if (conflicts.length > 0) {
    throw overwriteRefusal(conflicts, unrecorded, notes, unprovable, edited, gone, unreadable);
  }
}

/**
 * Print compilation stats.
 */
function printStats(stats: CompileResult['stats']): void {
  ConsoleOutput.newline();
  ConsoleOutput.stats(
    `Stats: ${stats.totalTime}ms ` +
      `(resolve: ${stats.resolveTime}ms, ` +
      `validate: ${stats.validateTime}ms, ` +
      `format: ${stats.formatTime}ms)`
  );
}

/**
 * Lines that name, for each prompt that composes blocks, the blocks and the files they came from.
 * Composed text ships inside the prompt, so the author sees where it comes from.
 */
export function formatComposition(composition: CompileResult['composition']): string[] {
  if (!composition || composition.length === 0) return [];
  return [
    'Composed prompts (this text is public once shipped):',
    ...composition.flatMap(({ prompt, blocks }) => [
      `  ${prompt}`,
      ...blocks.map(({ block, files }) => `    ${block}: ${files.join(', ') || 'unknown source'}`),
    ]),
  ];
}

/**
 * Print the composition of prompts.
 */
function printComposition(composition: CompileResult['composition']): void {
  const lines = formatComposition(composition);
  if (lines.length === 0) return;
  ConsoleOutput.newline();
  lines.forEach((line, index) =>
    index === 0 ? ConsoleOutput.info(line) : ConsoleOutput.muted(line)
  );
}

/**
 * Print compilation warnings.
 */
function printWarnings(warnings: CompileResult['warnings']): void {
  if (warnings.length > 0) {
    ConsoleOutput.newline();
    console.log(`Warnings (${warnings.length}):`);
    for (const warn of warnings) {
      ConsoleOutput.warning(`${warn.ruleId}: ${warn.message}`);
      if (warn.suggestion) {
        ConsoleOutput.muted(`suggestion: ${warn.suggestion}`);
      }
    }
  }
}

/** Report shared files on disk that match none of the other recorded builds. */
async function verifySharedBuildChecks(
  sharedCheck: SharedBuildCheck,
  markers: MarkerMode | undefined
): Promise<boolean> {
  const unverified = new Set<string>();
  for (const { path, others } of sharedCheck.pending) {
    const outputs = sharedCheck.outputs.get(path) ?? [];
    const existing = await readFileOrUndefined(path);
    const verified =
      existing !== undefined &&
      outputs.some(
        ({ build, output, content }) =>
          others.has(build) &&
          (isSameOutput(output, existing, content, {
            markers,
            resource: false,
          }) ||
            (!existing.includes('\0') &&
              isSameOutput(output, withLf(existing), withLf(content), {
                markers,
                resource: false,
              })))
      );
    if (!verified) unverified.add(path);
  }
  for (const path of unverified) {
    ConsoleOutput.error('Generated file does not match any shared build: ' + path);
  }
  return unverified.size === 0;
}

/**
 * Compile all named build profiles in deterministic key order.
 * Each profile is compiled independently with its own entry, output, and targets.
 */
async function compileAllBuilds(options: CompileOptions, services: CliServices): Promise<boolean> {
  const logger = createCliLogger();
  const projectRoot = resolveProjectRoot(options);
  const configPath = resolveProjectConfigPath(projectRoot, options);
  const config = await loadEffectiveConfig(configPath);

  const buildNames = Object.keys(getBuildProfiles(config));
  if (buildNames.length === 0) {
    ConsoleOutput.warning('No named build profiles found in config.builds');
    return true;
  }

  // Deterministic key order
  buildNames.sort();

  let failed = 0;
  let succeeded = 0;

  // Kept skill files which had their warning in an earlier build
  const namedSkills = new Set<string>();
  const sharedCheck: SharedBuildCheck | undefined =
    options.check === true
      ? { builds: new Set(buildNames), outputs: new Map(), pending: [] }
      : undefined;
  for (const buildName of buildNames) {
    ConsoleOutput.info(`Compiling build profile: ${buildName}`);
    try {
      const successful = await compileCommandWithResult(
        {
          ...options,
          build: buildName,
          allBuilds: false,
          watch: false,
        },
        services,
        namedSkills,
        sharedCheck
      );
      if (successful) {
        succeeded++;
      } else {
        failed++;
        ConsoleOutput.error(`Build profile "${buildName}" failed`);
      }
    } catch (err) {
      failed++;
      ConsoleOutput.error(`Build profile "${buildName}" failed: ${messageWithCode(err)}`);
    }
  }

  if (sharedCheck && !(await verifySharedBuildChecks(sharedCheck, config.output?.markers))) {
    failed++;
  }

  logger.verbose(`Compiled ${succeeded} build profile(s), ${failed} failed`);
  if (failed > 0) {
    process.exitCode = 1;
  }

  if (options.watch) {
    startWatchMode(projectRoot, config, () =>
      compileCommandWithResult({ ...options, watch: false }, services)
    );
  }

  return failed === 0;
}

/**
 * Compile PromptScript files to target formats.
 */
export async function compileCommand(
  options: CompileOptions,
  services: CliServices = createDefaultServices()
): Promise<void> {
  await compileCommandWithResult(options, services);
}

/** What `--strict` refuses before a write: two main files with one path, or a wrong onlyFor list. */
function findStrictFailure(
  result: CompileResult
): { title: string; messages: string[] } | undefined {
  const collisions = result.outputPlan?.collisions.filter(isMainFileCollision) ?? [];
  if (collisions.length > 0) {
    const messages = collisions.map((collision) => {
      const { message, suggestion } = describeOutputCollision(collision);
      return `${message} ${suggestion}`;
    });
    return { title: 'Output path conflict detected', messages };
  }
  const warnings = result.warnings.filter(({ ruleName }) => ruleName.includes('only-for'));
  if (warnings.length === 0) return undefined;
  return {
    title: 'An onlyFor list does not fit the targets',
    messages: warnings.map(({ ruleId, message, suggestion }) =>
      [`${ruleId}: ${message}`, suggestion].filter(Boolean).join(' ')
    ),
  };
}

async function compileCommandWithResult(
  options: CompileOptions,
  services: CliServices,
  namedSkills = new Set<string>(),
  sharedCheck?: SharedBuildCheck
): Promise<boolean> {
  if (options.target && options.format && options.target !== options.format) {
    ConsoleOutput.error('Cannot use --target and --format with different values');
    process.exitCode = 1;
    return false;
  }

  // Reject --build combined with --all-builds
  if (options.build && options.allBuilds) {
    ConsoleOutput.error('Cannot use --build with --all-builds');
    process.exitCode = 1;
    return false;
  }

  // Handle --all-builds: compile every named build profile in deterministic order
  if (options.allBuilds) {
    try {
      return await compileAllBuilds(options, services);
    } catch (error) {
      ConsoleOutput.error(messageWithCode(error));
      process.exitCode = 1;
      return false;
    }
  }

  const spinner = createSpinner('Loading configuration...').start();
  const nothingToRecord = (): Promise<void> => Promise.resolve();
  let recordWritten = nothingToRecord;
  const logger = createCliLogger();

  try {
    // Resolve project root from --cwd option or current working directory
    const projectRoot = resolveProjectRoot(options);

    logger.verbose('Loading configuration...');
    const configPath = resolveProjectConfigPath(projectRoot, options);
    const config = await loadEffectiveConfig(configPath);
    const buildProfile = getBuildProfile(config, options.build);

    // --format is an alias for --target
    const selectedTarget = options.target ?? options.format;
    const targetEntries = buildProfile?.targets ?? config.targets;
    const parsedTargets = parseTargetEntries(targetEntries);
    let targets: { name: string; config?: TargetConfig }[];
    if (selectedTarget) {
      // Find the matching target entry to preserve configured options
      // (version, convention, skillBaseDir, etc.) instead of discarding them
      const matched = parsedTargets.find((t) => t.name === selectedTarget);
      targets = matched ? [matched] : [{ name: selectedTarget }];
    } else {
      targets = parsedTargets;
    }

    // Resolve the resource selection early so an invalid kind fails before
    // any compilation work. The CLI flag wins over config.output.resources.
    // The CLI registers --resources with an empty-array default, so an empty
    // list means the flag was absent and the configured value applies.
    const cliResources =
      options.resources && options.resources.length > 0 ? options.resources : undefined;
    const resourceSelection = parseResourceSelection(cliResources ?? config.output?.resources);
    if (resourceSelection.invalid.length > 0) {
      spinner.fail('Invalid resource selection');
      ConsoleOutput.error(unknownResourceKindsMessage(resourceSelection.invalid));
      process.exitCode = 1;
      return false;
    }
    const resourceKinds = new Set(resourceSelection.kinds);

    if (targets.length === 0) {
      spinner.fail('No compilation targets');
      ConsoleOutput.error(
        describeEmptyTargets({
          buildName: options.build,
          fromBuildProfile: buildProfile?.targets !== undefined,
          entries: targetEntries,
          availableBuilds: Object.keys(config.builds ?? {}),
        })
      );
      process.exitCode = 1;
      return false;
    }

    const storedLockfile = await loadCompileLockfile(projectRoot, logger);
    const lockfile = storedLockfile && openLockfile(storedLockfile, config);
    const vendorDir = resolve(projectRoot, '.promptscript/vendor');

    // Resolve registry path - use CLI flag override, or resolve from config (handles git registries)
    let registry: ProjectResolverContext['registry'];
    if (options.registry) {
      registry = { path: options.registry };
    } else {
      spinner.text = 'Resolving registry...';
      const found = await resolveRegistryPath(config, { vendorDir, lockfile });
      registry = found;
      if (found.isRemote) {
        logger.verbose(`Using cached git registry: ${resolveProjectPath(projectRoot, found.path)}`);
      }
    }

    spinner.text = 'Compiling...';
    logger.verbose(`Registry: ${resolveProjectPath(projectRoot, registry.path)}`);
    logger.debug(`Config: ${printableConfig(config)}`);

    // Resolve Prettier options from config
    const prettierOptions = await resolvePrettierOptions(config, projectRoot);

    // Load bundled PromptScript skill if not disabled.
    // Design decision: The CLI checks the config flag and decides whether to pass skillContent.
    // The Compiler simply checks if skillContent was provided — it does NOT read config.
    // This keeps the Compiler's API clean (provide content = inject, omit = skip).
    let skillContent: string | undefined;
    if (config.includePromptScriptSkill !== false) {
      skillContent = await loadBundledSkillContent(logger);
    }

    const configuredOutput = options.output ?? buildProfile?.output ?? config.output?.baseDir;
    const outputBase = resolveOutputBase(projectRoot, configuredOutput);

    const localPath = resolve(projectRoot, '.promptscript');
    const skills = await trackSkillSources(outputBase, projectRoot);
    const resolverOptions = projectResolverOptions(config, {
      projectRoot,
      registry,
      vendorDir,
      lockfile,
      skillHooks: skills.hooks,
    });
    const compiler = new Compiler({
      resolver: resolverOptions,
      validator: { ...config.validation, targets: validatorTargets(parsedTargets) },
      formatters: targets,
      customConventions: config.customConventions,
      prettier: prettierOptions,
      models: config.models,
      logger,
      skillContent,
      ignoreHashes: options.ignoreHashes,
      markers: config.output?.markers,
      verbatimMarkdown: config.formatting?.postFormat === false,
    });

    const entry = buildProfile?.entry ?? config.input?.entry;
    const entryPath = entry
      ? resolveProjectPath(projectRoot, entry)
      : resolve(localPath, 'project.prs');

    if (!existsSync(entryPath)) {
      spinner.fail('Entry file not found');
      ConsoleOutput.error(`File not found: ${entryPath}`);
      ConsoleOutput.muted(
        options.build ? `Check config.builds.${options.build}.entry` : 'Run: prs init'
      );
      process.exitCode = 1;
      return false;
    }

    const result = await compiler.compile(entryPath);

    if (!result.success) {
      spinner.fail('Compilation failed');
      ConsoleOutput.newline();
      printErrors(result.errors);
      process.exitCode = 1;
      return false;
    }

    const strictFailure = options.strict ? findStrictFailure(result) : undefined;
    if (strictFailure) {
      spinner.fail(strictFailure.title);
      strictFailure.messages.forEach((message) => ConsoleOutput.error(message));
      process.exitCode = 1;
      return false;
    }

    // Hint about lockfile if registries are configured but no lockfile exists
    if (config.registries && Object.keys(config.registries).length > 0 && !lockfile) {
      logger.verbose('Tip: Run "prs lock" to pin remote dependencies for reproducible builds.');
    }

    // Writing to a sibling directory is a supported build-profile layout, but a
    // base directory that leaves the project comes from a checked-in file, so
    // say where the files are going instead of doing it silently.
    if (!options.output && configuredOutput && !isPathInsideDir(configuredOutput, projectRoot)) {
      ConsoleOutput.warning(
        `Configured output directory "${configuredOutput}" is outside the project root ${projectRoot}`
      );
    }
    const check = options.check === true;
    const effectiveOptions = {
      ...options,
      output: outputBase,
      force: options.force ?? config.output?.overwrite,
      // --check plans everything like a dry run and writes nothing.
      dryRun: options.dryRun === true || check,
    };
    // A home output root without a resource selection writes root
    // instruction files into the user's home; say so before it happens.
    if (resourceKinds.size === 0 && effectiveOptions.output === homedir()) {
      ConsoleOutput.warning(
        `Output directory is your home directory; root instruction files (for example CLAUDE.md, AGENTS.md) will be written there. Use --resources to install only generated agent and skill directories.`
      );
    }
    const hasFactoryTarget = targets.some((target) => target.name === 'factory');
    // Resource-only runs skip legacy hook migration: the migration rewrites
    // .factory/settings.json as a side effect of a full compile.
    const migrateFactoryHooks = options.migrateFactoryHooks !== false && resourceKinds.size === 0;
    const factoryHooksFile = getFactoryHooksFile(targets);
    const legacyMigration =
      hasFactoryTarget && migrateFactoryHooks
        ? await prepareLegacyFactoryMigration(result.outputs, effectiveOptions.output, {
            hooksFile: factoryHooksFile,
          })
        : undefined;
    const legacySettingsPath =
      hasFactoryTarget && !migrateFactoryHooks && factoryHooksFile !== 'settings.json'
        ? await detectLegacyFactorySettingsHooks(effectiveOptions.output, true)
        : undefined;
    const finalized = await finalizeOutputPlan(result, {
      header: config.output?.header,
      projectRoot,
      logger,
      additionalOutputPaths: legacyMigration ? ['.factory/hooks.json'] : [],
      postFormat: config.formatting?.postFormat,
    });
    result.warnings = replaceOverlongWarnings(
      result.warnings,
      result.outputPlan,
      finalized.outputPlan
    );
    let effectiveOutputs = finalized.outputs;
    const skillBaseDirs = collectSkillBaseDirs(targets);
    if (legacyMigration?.settingsFolded) {
      // The migration rewrites settings.json with the generated keys already merged.
      effectiveOutputs.delete('.factory/settings.json');
    }
    if (resourceKinds.size > 0) {
      const filtered = filterOutputsByResources(
        finalized.outputPlan,
        finalized.outputs,
        resourceKinds,
        skillBaseDirs
      );
      effectiveOutputs = filtered.outputs;
      ConsoleOutput.info(
        `Resource-only compile: kept ${filtered.kept} file(s), omitted ${filtered.dropped}`
      );
    }
    // Release files are written only by prs release, so a target output there would let
    // overwrite protection and cleanup own them.
    const releaseDirectory = resolve(projectRoot, RELEASE_DIRECTORY);
    const configFile = configPath ?? resolve(projectRoot, 'promptscript.yaml');
    for (const output of effectiveOutputs.values()) {
      const outputPath = resolve(effectiveOptions.output, output.path);
      if (isPathInsideDirFolded(outputPath, releaseDirectory)) {
        throw new ReleaseError(
          PS5008_OUTPUT_IN_RELEASE_DIRECTORY,
          `PS5008: Output "${output.path}" lies inside ${RELEASE_DIRECTORY}, which belongs to prs release. ` +
            `Point the target output elsewhere in ${basename(configFile)}.`,
          configFile
        );
      }
    }
    const markerMode = config.output?.markers ?? 'timestamp';
    skills.warnKept();
    const layOut = (
      output: FormatterOutput,
      planned: string,
      hasHeader?: boolean
    ): Promise<string> =>
      layOutAsPlanned(output, planned, {
        header: hasHeader ? undefined : config.output?.header,
        projectRoot,
        logger,
        postFormat: config.formatting?.postFormat,
      });
    const keptSkills = await keepSkillSources(effectiveOutputs, {
      outputRoot: effectiveOptions.output,
      read: skills.read,
      from: skills.from,
      appended: skills.appended(),
      format: layOut,
    });
    for (const path of keptSkills) {
      const file = resolve(effectiveOptions.output, path);
      if (!namedSkills.has(file)) ConsoleOutput.warning(describeKeptSkill(path));
      namedSkills.add(file);
    }
    const installedSkills = await findInstalledSkills(
      effectiveOptions.output,
      skills.read,
      skills.from,
      universalSkillsKeys(config.universalDir)
    );
    for (const text of describeSkillsWithoutFiles(
      effectiveOutputs,
      installedSkills,
      effectiveOptions.output
    )) {
      if (!namedSkills.has(text)) ConsoleOutput.warning(text);
      namedSkills.add(text);
    }
    const { useManifest, scope, previousManifest } = await openManifest(
      config,
      effectiveOptions,
      configPath ?? findConfigFile() ?? configFile,
      effectiveOutputs,
      { selectedTarget, partial: resourceKinds.size > 0 }
    );
    const oldSkillFiles = describeOldSkillFiles(
      Object.entries(previousManifest?.files ?? {}).flatMap(([path, { recovered }]) =>
        recovered ? [] : path
      ),
      installedSkills,
      effectiveOptions.output
    );
    if (oldSkillFiles !== undefined && !namedSkills.has(oldSkillFiles)) {
      ConsoleOutput.warning(oldSkillFiles);
      namedSkills.add(oldSkillFiles);
    }
    const writeResult = createWriteResult();
    const confirmSkillRemoval =
      !effectiveOptions.dryRun && isTTY() && process.stdin.isTTY === true
        ? (folders: readonly string[]) => {
            spinner.stop();
            const list = folders.map((folder) => `  ${folder}`).join('\n');
            return services.prompts.confirm({
              message:
                'These unmarked copies may contain the only remaining files of a skill:\n' +
                `${list}\nRemove them?`,
              default: false,
            });
          }
        : undefined;
    const manifestRun = (): ManifestSyncOptions => {
      // A mode update changes no content, so it gives no ownership of the file.
      const modeOnly = new Set(writeResult.modeOnly);
      const contentWritten = new Set([
        ...writeResult.written.filter((path) => !modeOnly.has(path)),
        ...writeResult.accepted.keys(),
      ]);
      const outputs = new Map(
        [...effectiveOutputs].map(([key, output]) => {
          const found = writeResult.accepted.get(resolve(effectiveOptions.output, output.path));
          return [key, found === undefined ? output : { ...output, content: found }];
        })
      );
      return {
        // Only what this run wrote or left unchanged can be listed. A resource compile
        // plans more than it writes, and the rest can hold files of the user.
        outputs,
        skipped: new Set([
          ...writeResult.skipped,
          ...[...writeResult.linked, ...writeResult.installed].map(({ path }) =>
            resolve(effectiveOptions.output, path)
          ),
          ...writeResult.merged,
        ]),
        written: contentWritten,
        markedBefore: new Set(writeResult.markedBefore),
        ownLineEndings: new Set(writeResult.ownLineEndings),
        projectRoot,
        displacedSkills: new Set(
          result.outputPlan?.collisions
            .filter((collision) => collision.incomingRole === 'injected')
            .map((collision) => collision.path)
        ),
        outputRoot: effectiveOptions.output,
        scope,
        dryRun: effectiveOptions.dryRun,
        partial: resourceKinds.size > 0,
        force: effectiveOptions.force,
        forceSkillRemoval: options.force,
        confirmSkillRemoval,
        sources: {
          directories: universalSkillsKeys(config.universalDir),
          read: skills.read,
          inline: skills.inline(),
          from: skills.from,
          skillBaseDirs,
          written: contentWritten,
        },
      };
    };
    if (useManifest) recordWritten = () => recordWrittenFiles(manifestRun());
    // Ask before the linked-skill check and outside the manifest lock.
    const approvedSkillRemoval = useManifest
      ? await confirmPendingSkillRemoval(manifestRun())
      : undefined;
    const findRemovals = async (): Promise<string[]> => {
      if (resourceKinds.size > 0) return [];
      const cleanup = await cleanupManagedOutputs(new Map(finalized.outputs), {
        outputRoot: effectiveOptions.output,
        dryRun: true,
        omittedDirectories: result.outputPlan?.omittedManagedDirectories,
        recorded: previousManifest?.files,
        ...withKeptFiles(
          cleanupRecords(previousManifest, scope, useManifest),
          installedSkills.files
        ),
        header: config.output?.header,
      });
      if (!useManifest) return cleanup.removed;
      const { sources } = manifestRun();
      const planned = new Set(effectiveOutputs.keys());
      const root = effectiveOptions.output;
      const found = await findStaleManifestFiles(previousManifest, planned, root, scope, sources);
      const stale = withoutFilesBelowLinks(found, root);
      const { files: removable } = removableManifestFiles(
        stale,
        options.force,
        previousManifest,
        approvedSkillRemoval
      );
      const files = withRecordedHashes(previousManifest, removable);
      const removal = await removeStaleGeneratedFiles(files, { outputRoot: root, dryRun: true });
      return [...cleanup.removed, ...removal.removed];
    };
    const linkedSkills = await findLinkedSkills(effectiveOutputs, {
      plan: finalized.outputPlan,
      skillBaseDirs: collectSkillBaseDirs(targets),
      outputFolders: getOutputFolders(config, projectRoot),
      selected: { build: options.build, target: selectedTarget },
      targets: targets.map(({ name }) => name),
      outputRoot: effectiveOptions.output,
      manifest: previousManifest,
      read: skills.read,
      findRemovals,
    });
    const ownership: WriteOwnership = {
      linkedSkills,
      installedSkills,
      // `options.force` is --force only, without `output.overwrite`
      ...(previousManifest && !options.force
        ? {
            recovered: await findRecoveredFiles(
              previousManifest,
              { read: skills.read, inline: skills.inline(), from: skills.from },
              effectiveOptions.output
            ),
          }
        : {}),
      markers: markerMode,
      ...(sharedCheck && useManifest ? { sharedCheck, scope } : {}),
      keepsManifest: useManifest,
      appendedSources: skills.appended(),
      grokWithoutVersion: isGrokWithoutVersion(targets),
      sharedSettings: getSharedSettings(config, options.build, options.output),
      ...(previousManifest ? { recorded: previousManifest } : {}),
      ...(previousManifest
        ? {
            manifest: await withoutReplacedSources(
              previousManifest,
              { read: skills.read, inline: skills.inline(), from: skills.from },
              effectiveOptions.output
            ),
          }
        : {}),
    };
    await writeOutputs(
      effectiveOutputs,
      effectiveOptions,
      config,
      services,
      ownership,
      writeResult
    );
    const changedLinks = await findChangedLinkedSkills(writeResult.linked, linkedSkills, {
      outputRoot: effectiveOptions.output,
      named: keptSkills,
      // Nothing was written, so the files of this run are not there yet
      ...(effectiveOptions.dryRun ? { planned: effectiveOutputs } : {}),
      header: config.output?.header,
      format: layOut,
    });
    // With --check it is an error at the end
    if (changedLinks.length > 0 && !check) {
      ConsoleOutput.warning(describeChangedLinkedSkills(changedLinks));
    }
    const isSettingsSelected =
      resourceKinds.size === 0 ||
      resourceKinds.has(classifyOutputResource('claude', CLAUDE_SETTINGS_PATH));
    if (isSettingsSelected && targets.some(writesPermissions)) {
      await noteKeptAllowRules(
        configuredAllowRules(config),
        effectiveOptions.output ?? process.cwd(),
        basename(configFile)
      );
    }
    // Everything --check finds out of date: files to write, files to remove.
    const drift: string[] = [...writeResult.written];
    const kept: string[] = [];
    const skillFolders: string[] = [];
    if (legacyMigration) {
      if (writeResult.skipped.includes(legacyMigration.hooksPath)) {
        throw new Error(
          `Legacy Factory migration was cancelled before ${legacyMigration.hooksPath} was written.`
        );
      }
      await finishLegacyFactoryMigration(
        legacyMigration,
        effectiveOptions.output,
        effectiveOptions.dryRun,
        writeResult.created.includes(legacyMigration.hooksPath)
      );
    }
    // Tracks a cleanup that could not run at all; the run must report
    // failure, not success, when obsolete outputs are left behind.
    let cleanupIncomplete = false;
    if (resourceKinds.size > 0) {
      // Managed cleanup compares the disk against the full plan; a filtered
      // plan would classify unselected files as obsolete and delete them.
      if (effectiveOptions.dryRun) {
        ConsoleOutput.dryRun('Would skip managed cleanup for resource-only compile');
      } else {
        ConsoleOutput.muted('Skipped managed cleanup for resource-only compile');
      }
    } else {
      const plannedOutputMap = new Map(finalized.outputs);
      // Read again, another config or build can have ended since this run started
      const records = await readRecords(effectiveOptions.output, effectiveOutputs, scope);
      const cleanupResult = await cleanupManagedOutputs(plannedOutputMap, {
        outputRoot: effectiveOptions.output,
        dryRun: effectiveOptions.dryRun,
        omittedDirectories: result.outputPlan?.omittedManagedDirectories,
        recorded: previousManifest?.files,
        ...withKeptFiles(cleanupRecords(records, scope, useManifest), installedSkills.files),
        header: config.output?.header,
      });
      drift.push(...cleanupResult.removed, ...(cleanupResult.rewritten ?? []));
      for (const removedPath of cleanupResult.removed) {
        if (effectiveOptions.dryRun) {
          ConsoleOutput.dryRun(`Would remove obsolete generated file: ${removedPath}`);
        } else {
          ConsoleOutput.muted(`Removed obsolete generated file: ${removedPath}`);
        }
      }
      // The manifest sync below warns about the files which it lists for this config and build
      const unlisted = (cleanupResult.edited ?? []).filter((path) => {
        const key = relative(resolve(effectiveOptions.output), path).replaceAll('\\', '/');
        const entry = records?.files[key];
        return !entry || entry.isGone;
      });
      for (const editedPath of unlisted) {
        if (isBelowLink(effectiveOptions.output, relative(effectiveOptions.output, editedPath))) {
          ConsoleOutput.info(describeFileBelowLink(editedPath));
          continue;
        }
        ConsoleOutput.warning(
          `Kept ${editedPath}: it was edited after PromptScript wrote it. ` +
            'Delete it by hand if it is not needed.'
        );
      }
      for (const removedDirectory of cleanupResult.removedDirectories) {
        if (effectiveOptions.dryRun) {
          ConsoleOutput.dryRun(`Would remove empty managed directory: ${removedDirectory}`);
        } else {
          ConsoleOutput.muted(`Removed empty managed directory: ${removedDirectory}`);
        }
      }
      for (const rewrittenPath of cleanupResult.rewritten ?? []) {
        if (effectiveOptions.dryRun) {
          ConsoleOutput.dryRun(`Would rewrite mixed managed hook file: ${rewrittenPath}`);
        } else {
          ConsoleOutput.muted(`Rewrote mixed managed hook file: ${rewrittenPath}`);
        }
      }
      for (const { path, names } of cleanupResult.removedHooks ?? []) {
        reportDroppedHooks(path, names, effectiveOptions.dryRun);
      }
      if (cleanupResult.unresolvedSelfInvocation) {
        ConsoleOutput.warn(
          'Managed output cleanup was skipped: this runtime cannot safely re-execute the CLI.'
        );
        ConsoleOutput.warn(
          'Remove obsolete generated files (PromptScript marker header) under the output directory manually, or reinstall the CLI.'
        );
        if (!effectiveOptions.dryRun) {
          process.exitCode = 1;
          cleanupIncomplete = true;
        }
      }
    }
    if (useManifest) {
      const manifestResult = await syncGeneratedManifest(manifestRun(), approvedSkillRemoval);
      recordWritten = nothingToRecord;
      drift.push(...manifestResult.drift);
      kept.push(...manifestResult.kept);
      skillFolders.push(...manifestResult.skillFolders);
      if (manifestResult.incomplete) {
        process.exitCode = 1;
        cleanupIncomplete = true;
      }
    }
    if (check) {
      spinner.stop();
      return reportCheck(drift, kept, skillFolders, changedLinks, writeResult);
    }
    // Report the outcome only after every output and cleanup step completed,
    // so a write-phase or cleanup failure never follows a success line.
    if (cleanupIncomplete) {
      spinner.fail('Compilation incomplete');
    } else {
      spinner.succeed('Compilation successful');
    }
    ConsoleOutput.newline();
    if (writeResult.unchanged.length > 0) {
      ConsoleOutput.muted(`Unchanged ${writeResult.unchanged.length} file(s)`);
    }
    if (writeResult.skipped.length > 0) {
      ConsoleOutput.muted(`Skipped ${writeResult.skipped.length} file(s)`);
    }

    if (legacySettingsPath) {
      result.warnings.push({
        ruleId: 'PS4002',
        ruleName: 'hook-compatibility',
        severity: 'warning',
        message:
          `${legacySettingsPath} contains a legacy "hooks" section. ` +
          'Run "prs hooks install factory" to migrate unambiguous hooks to .factory/hooks.json, ' +
          'or remove the "hooks" key manually after reviewing ambiguous entries.',
      });
    }

    const shadowingHooksPath = resolve(effectiveOptions.output, '.factory', 'hooks.json');
    if (
      hasFactoryTarget &&
      factoryHooksFile === 'settings.json' &&
      !options.dryRun &&
      existsSync(shadowingHooksPath)
    ) {
      result.warnings.push({
        ruleId: 'PS4002',
        ruleName: 'hook-compatibility',
        severity: 'warning',
        message:
          `${shadowingHooksPath} exists, so Factory ignores the hooks in .factory/settings.json ` +
          '(hooksFile: settings.json). Move its hooks to @hooks or remove the file.',
      });
    }

    printComposition(result.composition);
    printStats(result.stats);
    printWarnings(result.warnings);

    // Watch mode
    if (options.watch) {
      startWatchMode(projectRoot, config, () =>
        compileCommandWithResult({ ...options, watch: false }, services)
      );
    }
    return !cleanupIncomplete;
  } catch (error) {
    await recordWritten();
    if (error instanceof Error && error.name === 'ExitPromptError') {
      // User cancelled with Ctrl+C during prompt
      spinner.stop();
      ConsoleOutput.newline();
      ConsoleOutput.muted('Compilation cancelled');
      return false;
    }
    spinner.fail('Error');
    ConsoleOutput.error(messageWithCode(error));
    process.exitCode = 1;
    return false;
  }
}

/**
 * Start watch mode using project-relative include and exclude patterns.
 */
function startWatchMode(
  projectRoot: string,
  config: PromptScriptConfig,
  callback: () => Promise<boolean>
): void {
  ConsoleOutput.newline();
  ConsoleOutput.info('Watching for changes... (Ctrl+C to stop)');
  watchForChanges(projectRoot, config.watch, callback);
}

interface WatchEvent {
  action: 'changed' | 'added' | 'removed';
  path: string;
}

const DEFAULT_WATCH_INCLUDE = [
  '**/*.prs',
  '.promptscript/**/*',
  '.agents/**/*',
  'registry/**/*',
  'promptscript.yaml',
  'promptscript.yml',
  '.promptscriptrc.yaml',
  '.promptscriptrc.yml',
  'promptscript.lock',
];
const DEFAULT_WATCH_EXCLUDE = [
  '**/node_modules/**',
  '**/.git/**',
  '.promptscript/vendor/**',
  '.promptscript/releases/**',
];

function watchForChanges(
  projectRoot: string,
  watchConfig: PromptScriptConfig['watch'],
  callback: () => Promise<boolean>
): void {
  let debounceTimer: NodeJS.Timeout | null = null;
  let compileRunning = false;
  let compilePending = false;
  let pendingEvent: WatchEvent | undefined;
  const debounceMs = watchConfig?.debounce ?? 300;
  const includePatterns = watchConfig?.include ?? DEFAULT_WATCH_INCLUDE;
  const excludePatterns = watchConfig?.exclude ?? DEFAULT_WATCH_EXCLUDE;
  const matcherOptions = { dot: true, nocase: process.platform === 'win32' };

  const relativePath = (path: string): string => relative(projectRoot, path).replace(/\\/g, '/');
  const matches = (path: string, patterns: string[]): boolean => {
    const relative = relativePath(path);
    return patterns.some((pattern) => minimatch(relative, pattern, matcherOptions));
  };
  const shouldCompile = (path: string): boolean =>
    matches(path, includePatterns) && !matches(path, excludePatterns);

  const watcher = chokidar.watch(projectRoot, {
    persistent: true,
    ignoreInitial: true,
    followSymlinks: false,
    ignored: (path, stats) => {
      const normalized = relativePath(path);
      const candidate = stats?.isDirectory() === true ? `${normalized}/` : normalized;
      const excluded = excludePatterns.some((pattern) =>
        minimatch(candidate, pattern, matcherOptions)
      );
      if (excluded) return true;
      return stats?.isFile() === true && !matches(path, includePatterns);
    },
    awaitWriteFinish: {
      stabilityThreshold: 50,
      pollInterval: 10,
    },
  });

  const runCompilation = async (): Promise<void> => {
    if (compileRunning) {
      compilePending = true;
      return;
    }

    compileRunning = true;
    do {
      compilePending = false;
      const event = pendingEvent;
      pendingEvent = undefined;
      if (watchConfig?.clearScreen !== false) {
        console.clear();
      }
      ConsoleOutput.newline();
      if (event) {
        ConsoleOutput.info(`File ${event.action}: ${event.path}`);
      }
      try {
        await callback();
      } catch (error) {
        ConsoleOutput.error(`Watch compilation failed: ${messageWithCode(error)}`);
        process.exitCode = 1;
      }
    } while (compilePending);
    compileRunning = false;
  };

  const scheduleCompilation = (event: WatchEvent): void => {
    if (!shouldCompile(event.path)) return;
    pendingEvent = event;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
    }

    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runCompilation();
    }, debounceMs);
  };

  watcher.on('change', (filename) => scheduleCompilation({ action: 'changed', path: filename }));
  watcher.on('add', (filename) => scheduleCompilation({ action: 'added', path: filename }));
  watcher.on('unlink', (filename) => scheduleCompilation({ action: 'removed', path: filename }));
  watcher.on('unlinkDir', (filename) => scheduleCompilation({ action: 'removed', path: filename }));

  watcher.on('error', (error: unknown) => {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ConsoleOutput.error(`Watcher error: ${errorMessage}`);
    process.exitCode = 1;
  });
}
