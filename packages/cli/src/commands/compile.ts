import { dirname, basename, resolve, isAbsolute, relative } from 'node:path';
import { homedir } from 'node:os';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { readdirSync, existsSync, lstatSync, realpathSync } from 'node:fs';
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
import { collectSkillResourcePaths, ErrorCode, isValidLockfile, PSError } from '@promptscript/core';
import { codexConfigNote } from '../utils/codex-config-note.js';
import { differsInLineEndingsOnly, isSameOutput } from '../utils/markers.js';
import { isExecutableBitDrift } from '../utils/file-mode.js';

import type { CompileResult, FormatterOutput } from '@promptscript/compiler';
import { loadEffectiveConfig } from '../config/loader.js';
import { resolvePrettierOptions } from '../prettier/loader.js';
import { createSpinner, ConsoleOutput, isVerbose, isDebug } from '../output/console.js';
import { Compiler } from '@promptscript/compiler';
import { isTTY } from '../output/pager.js';
import { type CliServices, createDefaultServices } from '../services.js';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import { printableConfig } from '../utils/printable-config.js';
import { parseYaml } from '../utils/yaml.js';
import {
  detectOutputConflicts,
  isPathInsideDir,
  isPathInsideDirFolded,
  validateOutputPath,
} from '../utils/conflict-detector.js';
import {
  cleanupManagedOutputs,
  createHookOutputSafely,
  isCodexConfigPath,
  isHookOutputPath,
  isPromptScriptOwnedHookOutput,
  migrateCodexConfig,
  mergePromptScriptHookOutput,
  removeHookOutputIfUnchanged,
  removeStaleGeneratedFiles,
  rewriteHookOutputIfUnchanged,
} from '../utils/managed-output-cleanup.js';
import {
  buildGeneratedManifest,
  createOwnershipCheck,
  withoutReplacedSources,
  unmarkSkillSources,
  universalSkillsKeys,
  withRecordedHashes,
  type SkillSources,
  findStaleManifestFiles,
  GENERATED_MANIFEST_FILE,
  readGeneratedManifest,
  renderGeneratedManifest,
  type GeneratedManifest,
  type ManifestScope,
} from '../utils/generated-manifest.js';
import { trackSkillSources } from '../utils/skill-sources.js';
import {
  detectLegacyFactorySettingsHooks,
  getFactoryHooksFile,
  prepareLegacyFactoryMigration,
  type LegacyFactoryMigrationPlan,
} from '../utils/legacy-factory-hooks.js';
import { loadBundledSkillContent } from '../utils/bundled-skill.js';
import { formatKeptFilesHint, isPromptScriptOwnedOutput } from '../utils/output-ownership.js';
import { finalizeOutputPlan, withoutInjectedHeader } from '../utils/output-plan.js';
import {
  collectSkillBaseDirs,
  filterOutputsByResources,
  parseResourceSelection,
  unknownResourceKindsMessage,
} from '../utils/resource-filter.js';
import { describeProtectedUserFile } from '../utils/global-output-safety.js';
import { getBuildProfile, getBuildProfiles } from '../utils/build-profile.js';
import { parseTargetEntries } from '../utils/target-config.js';
import {
  projectResolverOptions,
  type ProjectResolverContext,
  resolveProjectConfigPath,
  resolveProjectPath,
  resolveProjectRoot,
} from '../utils/project-config.js';
import { PS5008_OUTPUT_IN_RELEASE_DIRECTORY, ReleaseError } from './release/errors.js';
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
  unchanged: string[];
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
  }
}

interface ManifestSyncOptions {
  previous: GeneratedManifest | undefined;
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
  { outputRoot, projectRoot }: Pick<ManifestSyncOptions, 'outputRoot' | 'projectRoot'>
): void {
  for (const directory of directories) {
    const gone = `Kept ${resolve(outputRoot, directory)}: the file its SKILL.md was generated from is gone.`;
    const hint = relative(projectRoot, resolve(outputRoot, directory)).replaceAll('\\', '/');
    ConsoleOutput.warning(
      outputs.has(`${directory}/SKILL.md`)
        ? `${gone} SKILL.md has other content now, so delete only the other files if you do not need them.`
        : `${gone} Delete ${hint} if you do not need it.`
    );
  }
}

function hasOtherFiles(directory: string, named: ReadonlySet<string>): boolean {
  if (!existsSync(directory)) return false;
  return readdirSync(directory, { recursive: true, withFileTypes: true }).some(
    (entry) => !entry.isDirectory() && !named.has(resolve(entry.parentPath, entry.name))
  );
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

/**
 * Remove generated files the manifest lists but this run no longer produces,
 * then write the new manifest. In dry-run mode nothing changes and the result
 * lists what would.
 */
async function syncGeneratedManifest(
  options: ManifestSyncOptions
): Promise<{ drift: string[]; incomplete: boolean }> {
  const { previous, outputs, skipped, outputRoot, scope, dryRun } = options;
  const drift: string[] = [];
  // No target is in the scope of a partial run, so it keeps every entry it did not write.
  const covered = options.partial ? { ...scope, targets: new Set<string>() } : scope;
  const stale = await findStaleManifestFiles(
    previous,
    new Set(outputs.keys()),
    outputRoot,
    covered,
    options.sources
  );
  const removal = await removeStaleGeneratedFiles(withRecordedHashes(previous, stale.unchanged), {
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
  warnOrphanedSkills(stale.orphaned ?? [], new Set(outputs.keys()), options);
  // A dry run removes nothing, so the files are still there.
  if (!dryRun) {
    const named = new Set(stale.edited.map((path) => resolve(outputRoot, path)));
    warnFilesLeftOfSkills(removal.removed, named);
  }
  for (const path of stale.edited) {
    const absolutePath = resolve(outputRoot, path);
    drift.push(absolutePath);
    ConsoleOutput.warning(
      `Kept stale generated file ${absolutePath}: it was edited after it was generated. Delete it by hand if it is not needed.`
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
    ...stale.unchanged.filter((path) => !removedPaths.has(resolve(outputRoot, path))),
  ];
  // A file the user chose to keep is theirs, so it never goes into the manifest.
  const files = await buildGeneratedManifest(
    previous,
    [...outputs.values()].filter((output) => !skipped.has(resolve(outputRoot, output.path))),
    outputRoot,
    covered,
    kept,
    options
  );
  const manifestPath = resolve(outputRoot, GENERATED_MANIFEST_FILE);
  const content = renderGeneratedManifest(files);
  const existing = await readFileOrUndefined(manifestPath);
  if (existing !== content) {
    if (dryRun) {
      drift.push(manifestPath);
      ConsoleOutput.dryRun(`Would write: ${manifestPath}`);
    } else if (lstatSync(manifestPath, { throwIfNoEntry: false })?.isSymbolicLink()) {
      ConsoleOutput.warning(`Skipped ${manifestPath}: it is a symbolic link.`);
    } else {
      // A resource-only run can write no file, so the directory may not be there.
      await mkdir(outputRoot, { recursive: true });
      await writeFile(manifestPath, content, 'utf-8');
      ConsoleOutput.success(manifestPath);
    }
  }
  return { drift, incomplete: removal.unresolvedSelfInvocation === true };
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
}

const NO_RECORD_NOTE = ` (no record of it in ${GENERATED_MANIFEST_FILE})`;

/** Why JSON files without a record are not overwritten, and the way out. */
function jsonNote(files: readonly string[]): string {
  return (
    'JSON files cannot carry a marker, so without `output.manifest: true` PromptScript cannot ' +
    `tell if it generated: ${files.join(', ')}. For each one it did, save the edits you made ` +
    'to it, set `output.manifest: true`, delete it and run prs compile.'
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

/** The error of files that are not overwritten without --force, with the reason. */
function overwriteRefusal(
  files: readonly string[],
  unrecorded: ReadonlySet<string>,
  notes: ReadonlyMap<string, ReadonlySet<string>>,
  unprovable: ReadonlySet<string>
): Error {
  const fileList = files
    .map((file) => `  - ${file}${unrecorded.has(file) ? NO_RECORD_NOTE : ''}`)
    .join('\n');
  const reason = files.some((file) => unrecorded.has(file))
    ? '\n\nWithout a record PromptScript cannot tell your edit from an older output. ' +
      'This happens after the manifest was turned on or lost. Save your edits first.'
    : '';
  // One reason can hold for several files, and one file can have several reasons
  const reasons = new Set(files.flatMap((file) => [...(notes.get(file) ?? [])]));
  const why = [...reasons].map((note) => `\n\n${note}`).join('');
  const named = files.filter((file) => unprovable.has(file));
  const json = named.length > 0 ? `\n\n${jsonNote(named)}` : '';
  // An unprovable file may well be our own output, so the heading must not deny it
  const what = named.length > 0 ? 'these files' : 'files not generated by PromptScript';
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
  outputRoot: string
): Promise<void> {
  for (const output of outputs) {
    const existing = await readFileOrUndefined(resolve(outputRoot, output.path));
    if (existing !== undefined) mergePromptScriptHookOutput(output.path, existing, output.content);
  }
}

/**
 * Write output files to disk or show dry-run preview.
 * Handles overwrite protection for user files.
 */
async function writeOutputs(
  outputs: Map<string, FormatterOutput>,
  options: CompileOptions,
  config: PromptScriptConfig,
  services: CliServices,
  ownership: WriteOwnership = {}
): Promise<WriteResult> {
  const result: WriteResult = {
    written: [],
    modeOnly: [],
    created: [],
    skipped: [],
    unchanged: [],
    conflicts: [],
    merged: [],
    unprovable: [],
    markedBefore: [],
    ownLineEndings: [],
  };
  let overwriteAll = false;
  const conflicts: string[] = [];
  const targetErrors: string[] = [];
  // `outputs` is produced from the finalized plan, so it already carries every
  // planned path and its write settings.
  const plannedOutputs = [...outputs.values()];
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
  const noteRecord = (output: FormatterOutput, outputPath: string): string => {
    if (ownership.grokWithoutVersion && output.target === 'grok' && output.path !== 'AGENTS.md') {
      // A Claude file which only the default version of grok writes
      addNote(outputPath, GROK_DEFAULT_NOTE);
    }
    const listed = ownership.recorded?.files[output.path] !== undefined;
    const json = output.path.endsWith('.json') && !isHookOutputPath(output.path);
    if (json && !listed && !ownership.keepsManifest) unprovable.add(outputPath);
    // Neither a skill resource nor a JSON file has a marker, only the manifest knows them
    if (!ownership.keepsManifest || listed || !(json || skillResources.has(output.path))) return '';
    unrecorded.add(outputPath);
    return NO_RECORD_NOTE;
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
    config.output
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

  // Pre-flight: a text or phases added to a SKILL.md must not go into that file, or they
  // are added again on each run. --force does not change this.
  const appended = new Set((ownership.appendedSources ?? []).map((path) => realpathSync(path)));
  const grown: string[] = [];
  for (const output of appended.size > 0 ? plannedOutputs : []) {
    const path = resolve(outputRoot, output.path);
    if (!existsSync(path) || !appended.has(realpathSync(path))) continue;
    // An empty append leaves the file as it is, so there is nothing to refuse.
    const existing = await readFileOrUndefined(path);
    if (existing === undefined || !sameContent(output, existing, output.content)) grown.push(path);
  }
  if (grown.length > 0) {
    const grownList = grown.map((path) => `  - ${path}`).join('\n');
    throw new PSError(
      `Refusing to write an appended text or the phases of an inline @use into the SKILL.md they were added to:\n${grownList}\n\nNo file was written. Move the whole skill folder, with its files, to .promptscript/skills/<name>.`,
      ErrorCode.INVALID_PATH
    );
  }

  await refuseUnmergeableSettings(plannedOutputs, outputRoot);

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
      if (existingContent !== undefined && isOwned(output.path, existingContent)) continue;
      noteRecord(output, outputPath);
      noteReasons(outputPath, existingContent, output.content);
      preflightConflicts.push(outputPath);
    }
    if (preflightConflicts.length > 0) {
      throw overwriteRefusal(preflightConflicts, unrecorded, notes, unprovable);
    }
  }

  // Another compile of the same project may have written the file since this run read it.
  // Nothing is left to do then, so the refused write is not an error.
  async function writtenByAnotherRun(
    output: FormatterOutput,
    outputPath: string,
    content: string
  ): Promise<boolean> {
    if (!lstatSync(outputPath, { throwIfNoEntry: false })?.isFile()) return false;
    const current = await readFileOrUndefined(outputPath);
    if (current === undefined || !sameContent(output, current, content)) return false;
    if (isExecutableBitDrift(output.mode, outputPath)) return false;
    ConsoleOutput.unchanged(outputPath);
    result.unchanged.push(outputPath);
    return true;
  }

  async function safeOverwrite(
    output: FormatterOutput,
    outputPath: string,
    existingContent: string | undefined,
    content: string
  ): Promise<boolean> {
    const outputRoot = options.output ? resolve(options.output) : process.cwd();
    const rewritten =
      existingContent !== undefined &&
      (await rewriteHookOutputIfUnchanged(
        outputPath,
        outputRoot,
        existingContent,
        content,
        output.mode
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
    }
    return rewritten;
  }

  async function safeCreate(
    output: FormatterOutput,
    outputPath: string,
    content: string
  ): Promise<boolean> {
    const outputRoot = options.output ? resolve(options.output) : process.cwd();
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
    const existingHookOutputOwned =
      existingContent !== undefined && isPromptScriptOwnedHookOutput(output.path, existingContent);
    // Force replaces the whole file, with the settings of the user in it
    const migratedCodexContent =
      existingContent === undefined || options.force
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
    const desiredContent =
      existingContent === undefined ? output.content : (mergedHookContent ?? output.content);
    if (isCodexConfigPath(output.path) && desiredContent !== output.content) {
      result.merged.push(outputPath);
    }
    if (output.path.endsWith('/SKILL.md') && existingContent !== undefined) {
      if (isPromptScriptOwnedOutput(output.path, existingContent)) {
        result.markedBefore.push(outputPath);
      }
    }

    // A file is up to date when it differs from the new output only by the
    // marker time. Rewriting such a file would change nothing else, so it is
    // skipped in every mode, including --force.
    const contentMatches =
      existingContent !== undefined && sameContent(output, existingContent, desiredContent);
    const modeDrift = contentMatches && isExecutableBitDrift(output.mode, outputPath);
    const keepsLineEndings =
      contentMatches &&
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
        result.unchanged.push(outputPath);
      } else if (
        existingContent !== undefined &&
        (options.force || mergedHookContent !== undefined || isOwned(output.path, existingContent))
      ) {
        ConsoleOutput.dryRun(`Would overwrite: ${outputPath}`);
        result.written.push(outputPath);
      } else {
        const recordNote = noteRecord(output, outputPath);
        const reason = unprovable.has(outputPath) ? CANNOT_TELL : 'not generated by PromptScript';
        const note = recordNote || ` (${reason})`;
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
        result.unchanged.push(outputPath);
        continue;
      }
      const modeUpdated = await rewriteHookOutputIfUnchanged(
        outputPath,
        options.output ? resolve(options.output) : process.cwd(),
        existingContent,
        existingContent,
        output.mode
      );
      if (modeUpdated) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
        result.modeOnly.push(outputPath);
      } else if (!(await writtenByAnotherRun(output, outputPath, existingContent))) {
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
    if (existingContent !== undefined && isOwned(output.path, existingContent)) {
      // Content changed - write with new marker
      if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
      }
      continue;
    }

    // Content differs or can't be read — could be a resource file we wrote before
    // or a user-created file (needs protection). Check for --force flag or overwriteAll.
    if (options.force || overwriteAll) {
      if (await safeOverwrite(output, outputPath, existingContent, desiredContent)) {
        ConsoleOutput.success(outputPath);
        result.written.push(outputPath);
      }
      continue;
    }

    // Check if we're in an interactive terminal
    if (!isTTY()) {
      // Non-interactive mode - collect conflicts for error
      noteRecord(output, outputPath);
      noteReasons(outputPath, existingContent, output.content);
      conflicts.push(outputPath);
      continue;
    }

    // Interactive mode - prompt user
    const note =
      noteRecord(output, outputPath) + noteReasons(outputPath, existingContent, output.content);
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

  // If there were target-level filesystem errors, fail
  if (targetErrors.length > 0) {
    throw new Error(
      `Some targets failed to write output:\n${targetErrors.map((e) => `  - ${e}`).join('\n')}`
    );
  }

  // If there were conflicts in non-interactive mode, fail with error
  if (conflicts.length > 0) {
    throw overwriteRefusal(conflicts, unrecorded, notes, unprovable);
  }

  return result;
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
        services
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

async function compileCommandWithResult(
  options: CompileOptions,
  services: CliServices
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

    // Detect output path conflicts before doing any work
    const conflicts = detectOutputConflicts(targets);
    if (conflicts.size > 0) {
      const lines = [...conflicts.entries()].map(
        ([path, names]) => `  ${path} <- ${names.join(', ')}`
      );
      if (options.strict) {
        spinner.fail('Output path conflict detected');
        ConsoleOutput.error(
          `Output path conflict detected:\n${lines.join('\n')}\n\nDisable one of the conflicting targets or assign a custom output path.`
        );
        process.exitCode = 1;
        return false;
      }
      for (const line of lines) {
        ConsoleOutput.warning(`Output path conflict: ${line.trim()}. Last target processed wins.`);
      }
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
      validator: config.validation,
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
    let effectiveOutputs = finalized.outputs;
    if (legacyMigration?.settingsFolded) {
      // The migration rewrites settings.json with the generated keys already merged.
      effectiveOutputs.delete('.factory/settings.json');
    }
    if (resourceKinds.size > 0) {
      const filtered = filterOutputsByResources(
        finalized.outputPlan,
        finalized.outputs,
        resourceKinds,
        collectSkillBaseDirs(targets)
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
    const useManifest = config.output?.manifest === true || markerMode === 'none';
    await unmarkSkillSources(effectiveOutputs, skills.read, effectiveOptions.output);
    // An existing manifest proves ownership even when this run does not write one,
    // for example right after markers change from none.
    const previousManifest = await readGeneratedManifest(effectiveOptions.output);
    const writeResult = await writeOutputs(effectiveOutputs, effectiveOptions, config, services, {
      markers: markerMode,
      keepsManifest: useManifest,
      appendedSources: skills.appended(),
      grokWithoutVersion: isGrokWithoutVersion(targets),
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
    });
    // Everything --check finds out of date: files to write, files to remove.
    const drift: string[] = [...writeResult.written];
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
      const cleanupResult = await cleanupManagedOutputs(plannedOutputMap, {
        outputRoot: effectiveOptions.output,
        dryRun: effectiveOptions.dryRun,
        omittedDirectories: result.outputPlan?.omittedManagedDirectories,
        recorded: previousManifest?.files,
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
      // The manifest sync below warns about the files which it lists
      const unlisted = (cleanupResult.edited ?? []).filter(
        (path) =>
          !previousManifest?.files[
            relative(resolve(effectiveOptions.output), path).replaceAll('\\', '/')
          ]
      );
      for (const editedPath of unlisted) {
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
      // A mode update changes no content, so it gives no ownership of the file.
      const modeOnly = new Set(writeResult.modeOnly);
      const contentWritten = new Set(writeResult.written.filter((path) => !modeOnly.has(path)));
      const manifestResult = await syncGeneratedManifest({
        previous: previousManifest,
        // Only what this run wrote or left unchanged can be listed. A resource compile
        // plans more than it writes, and the rest can hold files of the user.
        outputs: effectiveOutputs,
        skipped: new Set([...writeResult.skipped, ...writeResult.merged]),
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
        scope: {
          ...(options.build !== undefined ? { build: options.build } : {}),
          ...(selectedTarget !== undefined ? { targets: new Set([selectedTarget]) } : {}),
        },
        dryRun: effectiveOptions.dryRun,
        partial: resourceKinds.size > 0,
        sources: {
          directories: universalSkillsKeys(config.universalDir),
          read: skills.read,
          inline: skills.inline(),
          from: skills.from,
          written: contentWritten,
        },
      });
      drift.push(...manifestResult.drift);
      if (manifestResult.incomplete) {
        process.exitCode = 1;
        cleanupIncomplete = true;
      }
    }
    if (check) {
      spinner.stop();
      const outdated = new Set(drift);
      if (outdated.size > 0) {
        ConsoleOutput.error(
          `${outdated.size} generated file(s) out of date. Run prs compile to update them.`
        );
        if (writeResult.conflicts.length > 0) {
          const json =
            writeResult.unprovable.length > 0 ? ` ${jsonNote(writeResult.unprovable)}` : '';
          ConsoleOutput.error(`${formatKeptFilesHint(writeResult.conflicts.length)}${json}`);
        }
        process.exitCode = 1;
        return false;
      }
      ConsoleOutput.success('Generated files are up to date');
      return true;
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
