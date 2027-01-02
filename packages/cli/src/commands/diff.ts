import { resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import type { DiffOptions } from '../types.js';
import { collectSkillResourcePaths, type Logger } from '@promptscript/core';
import type { FormatterOutput } from '@promptscript/compiler';
import { loadEffectiveConfig, findConfigFile } from '../config/loader.js';
import { createSpinner, ConsoleOutput, isVerbose, isDebug } from '../output/console.js';
import { createPager, Pager } from '../output/pager.js';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import { isSameOutput, stripMarkers, type OutputComparison } from '../utils/markers.js';
import { resolvePrettierOptions } from '../prettier/loader.js';
import {
  buildCompilationDiff,
  createDiffOwnershipCheck,
  createCompilationDiffErrorReport,
  getOutdatedChanges,
  getPlannedContent,
  type CompilationDiffChange,
  type CompilationDiffReport,
} from '../utils/diff-report.js';
import { isExecutableBitDrift } from '../utils/file-mode.js';
import {
  ambiguousSkillRemovalWarning,
  cleanupRecords,
  withKeptFiles,
  findRecoveredFiles,
  findStaleManifestFiles,
  isRecordedFor,
  keepsGeneratedManifest,
  manifestProject,
  readRecords,
  universalSkillsKeys,
  withRecordedHashes,
} from '../utils/generated-manifest.js';
import {
  cleanupManagedOutputs,
  removeStaleGeneratedFiles,
  unreadableMergeNote,
} from '../utils/managed-output-cleanup.js';
import { loadProjectLockfile, resolveProjectPath } from '../utils/project-config.js';
import { trackSkillSources } from '../utils/skill-sources.js';
import { formatEditedStaleHint, formatKeptFilesHint } from '../utils/output-ownership.js';
import { loadBundledSkillContent } from '../utils/bundled-skill.js';
import {
  getFactoryHooksFile,
  prepareLegacyFactoryMigration,
} from '../utils/legacy-factory-hooks.js';
import {
  finalizeOutputPlan,
  layOutAsPlanned,
  replaceOverlongWarnings,
} from '../utils/output-plan.js';
import {
  describeChangedLinkedSkills,
  describeLinkedSkills,
  findChangedLinkedSkills,
  findLinkedSkills,
  isInLinkedSkill,
  staleFilesBelowLinks,
  withoutFilesBelowLinks,
} from '../utils/linked-skills.js';
import {
  assertNoGrownSkills,
  describeKeptSkill,
  describeOldSkillFiles,
  describeSkillsWithoutFiles,
  findInstalledSkills,
  keepSkillSources,
} from '../utils/installed-skills.js';
import {
  collectSkillBaseDirs,
  filterOutputsByResources,
  parseResourceSelection,
  unknownResourceKindsMessage,
} from '../utils/resource-filter.js';
import {
  getBuildProfile,
  getOutputFolders,
  getSharedHookFiles,
  getSharedSettings,
  isSoleFactoryHookWriter,
} from '../utils/build-profile.js';
import { parseTargetEntries } from '../utils/target-config.js';
import { createProjectCompiler } from '../utils/project-compiler.js';
import chalk from 'chalk';
import { printError, printErrors } from '../utils/located-errors.js';
import { printableWarning } from '../utils/resolver-warnings.js';
import { diffLines, type LineDiffEntry } from '../utils/line-diff.js';

/** Changed lines of one file which are printed without `--full`. */
const MAX_CHANGES_TO_SHOW = 20;

/**
 * Configure chalk color level based on options.
 */
function configureColors(options: DiffOptions): void {
  // --no-color takes precedence, then --color, then environment
  if (options.color === false) {
    chalk.level = 0;
  } else if (options.color === true) {
    chalk.level = 3; // Full color support
  }
  // Otherwise use chalk's auto-detection (respects NO_COLOR env var)
}

/**
 * Logger that surfaces post-format diagnostics only when --verbose/--debug is set.
 * Mirrors createCliLogger in compile.ts so diff and compile report Prettier
 * post-format warnings consistently.
 */
export function createDiffLogger(machineReadable = false): Logger {
  return {
    verbose: (message: string) => {
      if (machineReadable && (isVerbose() || isDebug())) {
        console.error(message);
      } else if (isVerbose() || isDebug()) {
        ConsoleOutput.verbose(message);
      }
    },
    debug: (message: string) => {
      if (machineReadable && isDebug()) {
        console.error(message);
      } else if (isDebug()) {
        ConsoleOutput.debug(message);
      }
    },
    warn: (message: string) => {
      const text = printableWarning(message);
      if (machineReadable) {
        console.error(text);
      } else {
        ConsoleOutput.warn(text);
      }
    },
  };
}

/**
 * Show preview of a new file's content.
 */
function printNewFilePreview(content: string, showFull: boolean, pager: Pager): void {
  const lines = content.split('\n');
  const maxLines = showFull ? lines.length : 10;
  const preview = lines.slice(0, maxLines);

  for (const line of preview) {
    pager.write(chalk.green(`  + ${line}`));
  }

  if (!showFull && lines.length > 10) {
    pager.write(chalk.gray(`  ... (${lines.length - 10} more lines)`));
  }
}

/**
 * Compare a single output file with existing content.
 *
 * @returns Whether a difference was printed
 */
async function compareOutput(
  output: FormatterOutput,
  outputRoot: string,
  showFull: boolean,
  pager: Pager,
  {
    isOwnedContent,
    header,
    overwrite,
    isShared,
    build,
    keepsMode,
    sharedHookFiles,
    ...comparison
  }: OutputComparison & {
    isOwnedContent: (content: string) => boolean;
    header?: string;
    overwrite?: boolean;
    isShared?: boolean;
    build?: string;
    /** Compile keeps the mode of a recovered file */
    keepsMode?: boolean;
    sharedHookFiles?: ReadonlySet<string>;
  }
): Promise<boolean> {
  const outputPath = resolve(outputRoot, output.path);
  const newContent = output.content;

  if (!existsSync(outputPath)) {
    // File doesn't exist - would be created
    pager.write(chalk.green(`+ ${outputPath} (new file)`));
    pager.write('');
    printNewFilePreview(newContent, showFull, pager);
    pager.write('');
    return true;
  }

  const existingContent = await readFile(outputPath, 'utf-8');
  const plannedContent = getPlannedContent(
    output,
    existingContent,
    header,
    overwrite,
    isShared,
    build,
    build !== undefined && sharedHookFiles?.has(output.path) !== true
  ).content;

  const isOwned = (): boolean => isOwnedContent(existingContent);
  const modeDrift = !keepsMode && isExecutableBitDrift(output.mode, outputPath);
  if (isSameOutput(output, existingContent, plannedContent, { ...comparison, isOwned })) {
    if (modeDrift) {
      pager.write(chalk.yellow(`~ ${outputPath} (executable bit differs)`));
      pager.write('');
      // Also when only advisory: the file is named as different, and --check has its own count
      return true;
    }
    pager.write(chalk.gray(`  ${outputPath} (no changes)`));
    return false;
  }

  pager.write(chalk.yellow(`~ ${outputPath} (modified)`));
  if (modeDrift) pager.write(chalk.gray('  (executable bit differs)'));
  pager.write('');

  // Line endings are one note, not a change of every line.
  const existingNorm = existingContent.replaceAll('\r\n', '\n');
  const plannedNorm = plannedContent.replaceAll('\r\n', '\n');
  const isSameText = isSameOutput(output, existingNorm, plannedNorm, comparison);
  if (isSameText || existingContent.includes('\r\n') !== plannedContent.includes('\r\n')) {
    pager.write(chalk.gray('  (line endings differ: CRLF vs LF)'));
  }
  if (!isSameText) {
    // Markers are noise in the diff, unless they are all that differs.
    const stripped = [stripMarkers(existingNorm), stripMarkers(plannedNorm)] as const;
    const [before, after] = stripped[0] === stripped[1] ? [existingNorm, plannedNorm] : stripped;
    printSimpleDiff(before.split('\n'), after.split('\n'), showFull, pager);
  }
  pager.write('');

  return true;
}

/** Say how to get past the files that compile keeps, as `compile --check` does. */
function reportKeptFiles(changes: CompilationDiffChange[]): void {
  // An unreadable file has unknown ownership, and --force does not help there.
  const kept = changes.filter(
    (change) => change.kind === 'user-owned' && change.ownership !== 'unknown'
  );
  if (kept.length === 0) return;
  ConsoleOutput.error(formatKeptFilesHint(new Set(kept.map((change) => change.path)).size));
}

/**
 * Name the merged settings files which could not be read, since `--force` would replace them
 * as a whole. Written to stderr, so the JSON report on stdout stays as it is.
 */
async function reportUnreadableSettings(
  outputs: Iterable<FormatterOutput>,
  outputRoot: string
): Promise<void> {
  for (const output of outputs) {
    const outputPath = resolve(outputRoot, output.path);
    // A file which cannot be opened has its own warning in the report.
    const existing = await readFile(outputPath, 'utf-8').catch(() => undefined);
    const note = existing === undefined ? undefined : unreadableMergeNote(output.path, existing);
    if (note) ConsoleOutput.error(`${outputPath}${note}`);
  }
}

/**
 * Name the files whose only difference is the marker or marker-like text, which the report
 * cannot show. Written to stderr, so the JSON report on stdout stays as it is.
 */
function reportMarkerDrift(paths: Set<string>, overwrite = false): void {
  if (paths.size === 0) return;
  for (const path of paths) {
    ConsoleOutput.error(`marker differs: ${path}`);
  }
  const kept = overwrite
    ? ''
    : ' A file whose marker was removed is not overwritten: delete it or run prs compile --force.';
  ConsoleOutput.error(
    `${paths.size} file(s) differ only in the marker or in marker-like text. Run prs compile.${kept}`
  );
  process.exitCode = 1;
}

/**
 * Name the stale files which compile keeps, because they were edited. Compile does not change
 * them, so they are not in the report. Written to stderr like {@link reportMarkerDrift}.
 */
function reportEditedStaleFiles(paths: readonly string[]): void {
  if (paths.length === 0) return;
  for (const path of paths) {
    ConsoleOutput.error(`stale, edited: ${path}`);
  }
  ConsoleOutput.error(formatEditedStaleHint(paths.length));
  process.exitCode = 1;
}

/**
 * Show diff between current output files and what would be generated.
 */
export async function diffCommand(options: DiffOptions): Promise<void> {
  configureColors(options);

  if (options.format !== undefined && options.format !== 'text' && options.format !== 'json') {
    ConsoleOutput.error(`Invalid output format: ${options.format}. Expected text or json.`);
    process.exitCode = 1;
    return;
  }

  const isJsonFormat = options.format === 'json';
  const projectRoot = process.cwd();
  const spinner = isJsonFormat
    ? createSpinner('').stop()
    : createSpinner('Loading configuration...').start();

  try {
    const config = await loadEffectiveConfig();
    const buildProfile = getBuildProfile(config, options.build);

    // --all is the default behavior when no target is specified
    const targetEntries = buildProfile?.targets ?? config.targets;
    const parsedTargets = parseTargetEntries(targetEntries);
    const targets = options.target
      ? [parsedTargets.find((target) => target.name === options.target) ?? { name: options.target }]
      : parsedTargets;

    if (targets.length === 0) {
      const availableBuilds = Object.keys(config.builds ?? {});
      let message: string;
      if (options.build) {
        const location =
          buildProfile?.targets !== undefined
            ? `config.builds.${options.build}.targets`
            : 'config.targets';
        message = `No compilation targets configured for build profile "${options.build}". Add an enabled target to ${location}.`;
      } else if (availableBuilds.length > 0) {
        message = `No compilation targets configured in config.targets. Run prs diff --build <name> (available: ${availableBuilds.join(', ')}) or add targets to promptscript.yaml.`;
      } else {
        message =
          'No compilation targets configured. Add a "targets" list to promptscript.yaml or run: prs init';
      }
      if (isJsonFormat) {
        console.log(
          JSON.stringify(
            createCompilationDiffErrorReport(
              [{ name: 'TargetError', code: 'DIFF0003', message }],
              [],
              projectRoot,
              options.includeContent
            ),
            null,
            2
          )
        );
      } else {
        spinner.fail('No compilation targets');
        ConsoleOutput.error(message);
      }
      process.exitCode = 1;
      return;
    }

    const lockfile = await loadProjectLockfile(projectRoot, config);
    const vendorDir = resolve(projectRoot, '.promptscript/vendor');

    if (!isJsonFormat) spinner.text = 'Resolving registry...';
    const registry = await resolveRegistryPath(config, {
      vendorDir,
      lockfile,
      readOnly: true,
    });

    if (!isJsonFormat) spinner.text = 'Compiling...';

    const logger = createDiffLogger(isJsonFormat);
    const prettierOptions = await resolvePrettierOptions(config, projectRoot);
    const skillContent =
      config.includePromptScriptSkill === false ? undefined : await loadBundledSkillContent(logger);
    const outputRoot = resolve(projectRoot, buildProfile?.output ?? config.output?.baseDir ?? '.');

    const skills = await trackSkillSources(outputRoot, projectRoot);
    const compiler = createProjectCompiler(config, {
      projectRoot,
      registry,
      vendorDir,
      lockfile,
      formatters: targets,
      logger,
      prettier: prettierOptions,
      skillContent,
      skillHooks: skills.hooks,
      ...(options.build !== undefined ? { buildName: options.build } : {}),
    });

    const entryPath = resolveProjectPath(
      projectRoot,
      buildProfile?.entry ?? config.input?.entry ?? './.promptscript/project.prs'
    );

    if (!existsSync(entryPath)) {
      const message = `File not found: ${entryPath}`;
      if (isJsonFormat) {
        console.log(
          JSON.stringify(
            createCompilationDiffErrorReport(
              [{ name: 'EntryError', code: 'DIFF0002', message }],
              [],
              projectRoot,
              options.includeContent
            ),
            null,
            2
          )
        );
      } else {
        spinner.fail('Entry file not found');
        ConsoleOutput.error(message);
        ConsoleOutput.muted(
          options.build ? `Check config.builds.${options.build}.entry` : 'Run: prs init'
        );
      }
      process.exitCode = 1;
      return;
    }

    const result = await compiler.compile(entryPath);

    if (!result.success) {
      if (isJsonFormat) {
        console.log(
          JSON.stringify(
            createCompilationDiffErrorReport(
              result.errors,
              result.warnings,
              projectRoot,
              options.includeContent
            ),
            null,
            2
          )
        );
      } else {
        spinner.fail('Compilation failed');
        ConsoleOutput.newline();

        printErrors(result.errors);
      }

      process.exitCode = 1;
      return;
    }

    // A resource-only run plans a part of the outputs, so it removes nothing.
    const resourceSelection = parseResourceSelection(config.output?.resources);
    if (resourceSelection.invalid.length > 0) {
      const message = unknownResourceKindsMessage(resourceSelection.invalid);
      if (isJsonFormat) {
        console.log(
          JSON.stringify(
            createCompilationDiffErrorReport(
              [{ name: 'ResourceError', code: 'DIFF0004', message }],
              [],
              projectRoot,
              options.includeContent
            ),
            null,
            2
          )
        );
      } else {
        spinner.fail('Invalid resource selection');
        ConsoleOutput.error(message);
      }
      process.exitCode = 1;
      return;
    }
    const resourceKinds = new Set(resourceSelection.kinds);
    const partial = resourceKinds.size > 0;
    const hasFactoryTarget = targets.some((target) => target.name === 'factory');
    if (hasFactoryTarget && !partial) {
      await prepareLegacyFactoryMigration(result.outputs, outputRoot, {
        hooksFile: getFactoryHooksFile(targets),
        buildName: options.build,
        soleWriter: isSoleFactoryHookWriter(
          getSharedHookFiles(config, options.build, undefined, projectRoot),
          options.build
        ),
      });
    }
    const finalized = await finalizeOutputPlan(result, {
      header: config.output?.header,
      projectRoot,
      logger,
      additionalOutputPaths: hasFactoryTarget ? ['.factory/hooks.json'] : [],
      postFormat: config.formatting?.postFormat,
    });
    const compileWarnings = replaceOverlongWarnings(
      result.warnings,
      result.outputPlan,
      finalized.outputPlan
    );

    const outputs = partial
      ? filterOutputsByResources(
          finalized.outputPlan,
          finalized.outputs,
          resourceKinds,
          collectSkillBaseDirs(targets)
        ).outputs
      : finalized.outputs;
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
    const keptSkills = await keepSkillSources(outputs, {
      outputRoot,
      read: skills.read,
      from: skills.from,
      appended: skills.appended(),
      format: layOut,
    });
    const installedSkills = await findInstalledSkills(
      outputRoot,
      skills.read,
      skills.from,
      universalSkillsKeys(config.universalDir)
    );

    // Files that compile would remove because the manifest lists them and no target writes them.
    const keepsManifest = keepsGeneratedManifest(config.output);
    const project = manifestProject(
      outputRoot,
      findConfigFile() ?? resolve(projectRoot, 'promptscript.yaml')
    );
    const plannedPaths = new Set(outputs.keys());
    const scope = {
      ...(options.build ? { build: options.build } : {}),
      ...(options.target ? { targets: new Set([options.target]) } : {}),
      project,
      builds: Object.keys(config.builds ?? {}),
      partial,
    };
    const manifest = await readRecords(outputRoot, outputs, scope);
    // Compile of single resources keeps every record it does not write
    const covered = partial ? { ...scope, targets: new Set<string>() } : scope;
    const oldSkillFiles = describeOldSkillFiles(
      Object.entries(manifest?.files ?? {}).flatMap(([path, { recovered }]) =>
        recovered ? [] : path
      ),
      installedSkills,
      outputRoot
    );
    const installedNotes = [
      ...keptSkills.map(describeKeptSkill),
      ...describeSkillsWithoutFiles(outputs, installedSkills, outputRoot),
      ...(oldSkillFiles === undefined ? [] : [oldSkillFiles]),
    ];
    const found = await findStaleManifestFiles(
      keepsManifest ? manifest : undefined,
      plannedPaths,
      outputRoot,
      covered,
      {
        directories: universalSkillsKeys(config.universalDir),
        read: skills.read,
        inline: skills.inline(),
        from: skills.from,
        written: new Set(),
      }
    );
    const stale = withoutFilesBelowLinks(found, outputRoot);
    const ambiguousSkillWarning = stale.ambiguous
      ? ambiguousSkillRemovalWarning(stale.ambiguous.folders)
      : undefined;

    // Compile keeps some of them, for example below a symlinked directory.
    const { removed } = await removeStaleGeneratedFiles(
      withRecordedHashes(manifest, stale.unchanged),
      { outputRoot, dryRun: true }
    );
    const removable = new Set(removed);
    const staleFiles = stale.unchanged.filter((path) => removable.has(resolve(outputRoot, path)));

    // The cleanup of a managed directory removes a file which differs only in CRLF line endings
    const findKeptStale = (report: CompilationDiffReport): string[] => {
      const changed = new Set(report.changes.map((change) => resolve(outputRoot, change.path)));
      return stale.edited
        .map((path) => resolve(outputRoot, path))
        .filter((path) => !changed.has(path));
    };

    // Compile leaves a linked skill folder as it is
    const findRemovals = async (): Promise<string[]> => {
      if (partial) return [];
      const cleanup = await cleanupManagedOutputs(new Map(finalized.outputs), {
        outputRoot,
        dryRun: true,
        omittedDirectories: result.outputPlan?.omittedManagedDirectories,
        recorded: manifest?.files,
        ...withKeptFiles(cleanupRecords(manifest, scope, keepsManifest), installedSkills.files),
        header: config.output?.header,
        buildName: options.build,
        sharedHookFiles: getSharedHookFiles(config, options.build, undefined, projectRoot),
      });
      return [...cleanup.removed, ...staleFiles.map((path) => resolve(outputRoot, path))];
    };
    const linkedSkills = await findLinkedSkills(outputs, {
      plan: finalized.outputPlan,
      skillBaseDirs: collectSkillBaseDirs(targets),
      outputFolders: getOutputFolders(config, projectRoot),
      selected: { build: options.build, target: options.target },
      targets: targets.map(({ name }) => name),
      outputRoot,
      manifest,
      read: skills.read,
      findRemovals,
    });
    const leftOut = [...outputs.values()].filter(({ path }) => isInLinkedSkill(path, linkedSkills));
    for (const { path } of leftOut) outputs.delete(path);
    await assertNoGrownSkills(
      outputs.values(),
      outputRoot,
      skills.appended(),
      config.output?.markers
    );
    const inInstalled = [...outputs.keys()].filter((path) => installedSkills.includes(path));
    for (const path of inInstalled) outputs.delete(path);
    // Compile takes the records of files out which lie below a link or in an installed skill
    const dropsRecords =
      keepsManifest &&
      (leftOut.some(({ path }) => isRecordedFor(covered, manifest, path)) ||
        Object.keys(manifest?.files ?? {}).some(
          (path) =>
            installedSkills.includes(path) &&
            // Compile keeps the record of a recovered copy
            !manifest?.files[path]?.recovered &&
            isRecordedFor(covered, manifest, path)
        ) ||
        staleFilesBelowLinks(found, outputRoot).length > 0);
    const changedLinks = await findChangedLinkedSkills(leftOut, linkedSkills, {
      outputRoot,
      named: keptSkills,
      planned: outputs,
      header: config.output?.header,
      format: layOut,
    });
    const linkWarning =
      changedLinks.length > 0 ? describeChangedLinkedSkills(changedLinks) : undefined;

    const recovered =
      manifest &&
      (await findRecoveredFiles(
        manifest,
        { read: skills.read, inline: skills.inline(), from: skills.from },
        outputRoot
      ));
    const check = options.check === true;
    const sharedSettings = getSharedSettings(config, options.build, undefined, projectRoot);
    const sharedHookFiles = getSharedHookFiles(config, options.build, undefined, projectRoot);
    const markerDrift = new Set<string>();
    const buildReport = (): Promise<CompilationDiffReport> =>
      buildCompilationDiff({
        skillSources: { read: skills.read, inline: skills.inline(), from: skills.from },
        staleFiles,
        linkedSkills,
        recovered,
        keptFiles: installedSkills.files,
        dropsRecords,
        partial,
        keepsManifest,
        manifest,
        scope,
        header: config.output?.header,
        overwrite: config.output?.overwrite,
        sharedSettings,
        sharedHookFiles,
        buildName: options.build,
        projectRoot,
        outputRoot,
        entryPath,
        outputs: outputs,
        warnings: [
          ...compileWarnings,
          ...finalized.warnings.map((message) => ({
            ruleId: 'PRETTIER',
            ruleName: 'prettier-post-format',
            severity: 'warning' as const,
            message,
          })),
          ...(linkWarning === undefined
            ? []
            : [
                {
                  ruleId: 'DIFF0007',
                  ruleName: 'linked-skill',
                  severity: 'warning' as const,
                  message: linkWarning,
                },
              ]),
          ...installedNotes.map((message) => ({
            ruleId: 'DIFF0006',
            ruleName: 'installed-skill',
            severity: 'warning' as const,
            message,
          })),
          ...(ambiguousSkillWarning
            ? [
                {
                  ruleId: 'DIFF0008',
                  ruleName: 'unmarked-skill-copy',
                  severity: 'warning' as const,
                  message: ambiguousSkillWarning,
                },
              ]
            : []),
        ],
        includeContent: options.includeContent,
        omittedDirectories: result.outputPlan?.omittedManagedDirectories,
        markers: config.output?.markers,
        onMarkerDrift: (path) => markerDrift.add(path),
      });

    if (isJsonFormat) {
      const report = await buildReport();
      console.log(JSON.stringify(report, null, 2));
      await reportUnreadableSettings(outputs.values(), outputRoot);
      if (!check) return;
      const outdated = getOutdatedChanges(report);
      if (outdated.length > 0 || linkWarning) process.exitCode = 1;
      reportKeptFiles(outdated);
      reportEditedStaleFiles(findKeptStale(report));
      reportMarkerDrift(markerDrift, config.output?.overwrite);
      return;
    }

    spinner.succeed('Diff computed');
    for (const line of describeLinkedSkills(linkedSkills)) ConsoleOutput.info(line);
    if (linkWarning) ConsoleOutput.warning(linkWarning);
    installedNotes.forEach((text) => ConsoleOutput.warning(text));
    if (ambiguousSkillWarning) ConsoleOutput.warning(ambiguousSkillWarning);
    ConsoleOutput.newline();
    let hasDiff = false;
    const showFull = options.full ?? false;
    const usePager = options.pager !== false;
    const pager = createPager(usePager);

    // Compare outputs with existing files
    const skillResources = collectSkillResourcePaths(outputs.keys());
    const isOwned = await createDiffOwnershipCheck(
      {
        outputs,
        skillSources: { read: skills.read, inline: skills.inline(), from: skills.from },
        keepsManifest,
        markers: config.output?.markers,
        header: config.output?.header,
        linkedSkills,
      },
      outputRoot,
      manifest
    );
    for (const output of outputs.values()) {
      const hasChanges = await compareOutput(output, outputRoot, showFull, pager, {
        markers: config.output?.markers,
        resource: skillResources.has(output.path),
        isOwnedContent: (content) => isOwned(output.path, content),
        header: config.output?.header,
        overwrite: config.output?.overwrite,
        isShared: sharedSettings.has(output.path),
        build: options.build,
        keepsMode: recovered?.has(output.path),
        sharedHookFiles,
      });
      if (hasChanges) {
        hasDiff = true;
      }
    }

    for (const path of staleFiles) {
      pager.write(chalk.red(`- ${resolve(outputRoot, path)} (removed)`));
      hasDiff = true;
    }

    // Compile also rewrites and removes files which no target writes any more.
    const report = await buildReport();
    const listed = new Set(
      [...[...outputs.values()].map((output) => output.path), ...staleFiles].map((path) =>
        resolve(outputRoot, path)
      )
    );
    for (const change of report.changes) {
      const path = resolve(outputRoot, change.path);
      if (listed.has(path)) continue;
      if (change.kind === 'removed') pager.write(chalk.red(`- ${path} (removed)`));
      else if (change.kind === 'changed') pager.write(chalk.yellow(`~ ${path} (modified)`));
      else continue;
      hasDiff = true;
    }

    const outdated = check ? getOutdatedChanges(report) : [];
    const keptStale = check ? findKeptStale(report) : [];

    if (
      !hasDiff &&
      outdated.length === 0 &&
      keptStale.length === 0 &&
      !linkWarning &&
      (!check || markerDrift.size === 0)
    ) {
      pager.write('');
      pager.write(chalk.green('  ✓ All files are up to date'));
    }

    // Flush output through pager
    await pager.flush();
    await reportUnreadableSettings(outputs.values(), outputRoot);

    if (outdated.length > 0) {
      for (const change of outdated) {
        ConsoleOutput.muted(`${change.kind}: ${change.path}`);
      }
      const count = new Set(outdated.map((change) => change.path)).size;
      ConsoleOutput.error(
        `${count} generated file(s) out of date. Run prs compile to update them.`
      );
      reportKeptFiles(outdated);
      process.exitCode = 1;
    }
    reportEditedStaleFiles(keptStale);
    if (check && linkWarning) process.exitCode = 1;
    if (check) reportMarkerDrift(markerDrift, config.output?.overwrite);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isJsonFormat) {
      console.log(
        JSON.stringify(
          createCompilationDiffErrorReport(
            [{ name: 'DiffError', code: 'DIFF0000', message }],
            [],
            projectRoot,
            options.includeContent
          ),
          null,
          2
        )
      );
    } else {
      spinner.fail('Error');
      printError(error);
    }
    process.exitCode = 1;
  }
}

/**
 * Keep the first changed lines, up to MAX_CHANGES_TO_SHOW.
 * Removed lines come before added ones, so each side gets half of the limit:
 * a rewritten file would otherwise show only removed lines. What one side does
 * not need goes to the other.
 */
function shortenDiff(entries: LineDiffEntry[]): LineDiffEntry[] {
  const half = MAX_CHANGES_TO_SHOW / 2;
  const removedCount = entries.filter((entry) => entry.kind === 'removed').length;
  const addedCount = entries.length - removedCount;
  const left = {
    removed: Math.max(half, MAX_CHANGES_TO_SHOW - addedCount),
    added: Math.max(half, MAX_CHANGES_TO_SHOW - removedCount),
  };
  return entries.filter((entry) => left[entry.kind]-- > 0);
}

/**
 * Print a simple diff between two sets of lines.
 * Lines are matched by content (see diffLines), so inserting or removing a
 * line does not report every line below it as changed.
 */
function printSimpleDiff(
  existingLines: string[],
  newLines: string[],
  showFull: boolean,
  pager: Pager
): void {
  const entries = diffLines(existingLines, newLines);
  const shown = showFull ? entries : shortenDiff(entries);

  for (const entry of shown) {
    if (entry.kind === 'removed') {
      pager.write(chalk.red(`  - ${entry.line}`));
    } else {
      pager.write(chalk.green(`  + ${entry.line}`));
    }
  }

  if (shown.length < entries.length) {
    pager.write(chalk.gray(`  ... (more changes not shown)`));
  }
}
