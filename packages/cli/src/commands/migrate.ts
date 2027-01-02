import { resolve } from 'node:path';
import {
  compareVersions,
  getLatestSyntaxVersion,
  getMinimumVersionForFeature,
  isValidVersion,
  SYNTAX_FEATURES,
  type PromptScriptConfig,
  type TargetEntry,
} from '@promptscript/core';
import { importMultipleFiles } from '@promptscript/importer';
import { fixSyntaxVersion } from './validate.js';
import type { MigrateOptions } from '../types.js';
import { type CliServices, createDefaultServices } from '../services.js';
import { ConsoleOutput, createSpinner, getContext, setContext } from '../output/console.js';
import {
  detectAITools,
  type AIToolTarget,
  type MigrationCandidate,
  type AIToolsDetection,
} from '../utils/ai-tools-detector.js';
import { createBackup, isGitRepo } from '../utils/backup.js';
import { copyToClipboard } from '../utils/clipboard.js';
import { generateMigrationPrompt } from '../utils/migration-prompt.js';
import {
  assertSafeWritePath,
  executeWritePlan,
  type PlannedFile,
  type PlannedWrite,
  type WritePlanResult,
} from '../utils/write-plan.js';
import {
  printForeignNotes,
  nextSteps,
  printSteps,
  printWarnings,
  printWarningsWithLines,
  printRulesOnly,
  shellPath,
  targetNames,
  type ForeignProject,
  type ForeignSource,
  type ImportPlace,
  type RulePlan,
  byFullPath,
  RULES_FOR_ALL,
} from '../migrate-sources/foreign-project.js';
import { filesOfBlocks, withoutOwnEntries } from '../migrate-sources/foreign-blocks.js';
import {
  blockFiles,
  earlierNotes,
  markedMigration,
  newEntry,
  onCurrentFiles,
  staleNotes,
  toUsePath,
  withImports,
} from '../migrate-sources/entry-file.js';
import {
  BLOCK_NAMES,
  blockPath,
  blocksForText,
  lostLines,
  MIGRATED_DIR,
  readProjectFacts,
  type ProjectFacts,
} from '../migrate-sources/project-facts.js';
import {
  folderNotes,
  installedSkillNotes,
  sharedOutputNotes,
  unwrittenNotes,
  versionNotes,
  withoutOffKinds,
  withoutUnlimitedAgents,
} from '../migrate-sources/foreign-targets.js';
import {
  addOldFileSteps,
  folderMentions,
  hasOldFiles,
  rulesInMainFile,
} from '../migrate-sources/old-files.js';
import { permissionWarnings } from '../migrate-sources/foreign-permissions.js';
import { defaultTargets, getSkillWrites, initCommand, selectMigrationStrategy } from './init.js';
import { stripControlCharacters } from './release/git.js';
import { CONFIG_FILES } from '../config/loader.js';
import { loadUserAndSystemConfig } from '../config/user-config.js';
import { parseConfigYaml } from '../config/env-yaml.js';
import { assertCompleteImport } from '../utils/import-result.js';
import { fileWithBlock, otherWarnings, printTextSections } from '../utils/import-report.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';
import { isTargetConfig, parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import { scopedRuleWarning } from '../utils/scoped-rules.js';
import {
  neededSyntax,
  raisedSyntax,
  syntaxOfCopies,
  TARGET_LIST_SYNTAX,
} from '../utils/needed-syntax.js';
import { readDeclaredSyntax, type DeclaredSyntax } from '../utils/declared-syntax.js';

export async function migrateCommand(
  options: MigrateOptions,
  services: CliServices = createDefaultServices()
): Promise<void> {
  const previousOutputStream = getContext().outputStream;
  setContext({ outputStream: 'stderr' });
  try {
    await runMigrateCommand(options, services);
  } finally {
    setContext({ outputStream: previousOutputStream });
  }
}

async function runMigrateCommand(options: MigrateOptions, services: CliServices): Promise<void> {
  try {
    validateOptions(options);

    const configPath = findProjectConfig(services);
    const detection = await detectAITools(services, () => importPlaces(configPath, services));
    const found = selectRequestedCandidates(detection, options.files);
    // Named files are all that the user wants
    const isWhole = !options.files?.length;
    const foreign = isWhole ? detection.foreign : undefined;
    // Without a config `init` leaves them out, when it knows the targets
    const ownConfig =
      detection.foreign && configPath ? await readProjectConfig(configPath, services) : undefined;
    // Also for named files, because each rule keeps its targets
    const rulePlan =
      detection.foreign && ownConfig
        ? detection.foreign.planRules(
            parseTargetEntries(getConfiguredTargetEntries(ownConfig)),
            found.map(({ path }) => path)
          )
        : RULES_FOR_ALL;
    printForeignNotes(rulePlan);
    const candidates = found.filter(({ path }) => !rulePlan.leftOut.includes(path));
    if (candidates.length === 0 && options.llm && foreign) {
      // A prompt takes only rules, so nothing else is read
      printForeignNotes(foreign);
      printRulesOnly(foreign);
      ConsoleOutput.info('No migration candidates found. No files changed.');
      return;
    }
    if (candidates.length === 0) {
      const names = foreign ? targetsAfter(foreign, ownConfig) : [];
      const project = await foreign?.read(
        options.targets ?? (names.length > 0 ? names : await targetsOfInit(detection))
      );
      if (!foreign || !project || !hasExtras(project)) {
        if (foreign && project) [foreign, project].forEach(printForeignNotes);
        const entries = async (): Promise<string[]> =>
          configPath
            ? getMigrationEntryPaths(await readProjectConfig(configPath, services))
            : ['.promptscript/project.prs'];
        const notes = isWhole && !options.llm ? await earlierNotes(entries, services) : [];
        ConsoleOutput.info(
          `${notes.length > 0 ? 'Nothing new to migrate' : 'No migration candidates found'}. No files changed.`
        );
        for (const note of notes) ConsoleOutput.info(stripControlCharacters(note));
        return;
      }
    }

    if (!configPath) {
      await initCommand(
        {
          _forceMigrate: true,
          _forceLlm: options.llm === true,
          _migrateFiles: candidates.map((candidate) => candidate.path),
          _migrateRulesOnly: !isWhole,
          yes: options.static === true || options.llm === true,
          autoImport: options.static === true,
          targets: options.targets,
          backup: options.backup,
          force: options.force,
          dryRun: options.dryRun,
          hooks: false,
        },
        services
      );
      return;
    }

    const config = await readProjectConfig(configPath, services);
    if (options.targets) {
      throw new Error('--targets can only be used when migration initializes a project');
    }
    const strategy = options.llm
      ? 'llm'
      : options.static
        ? 'static'
        : await selectMigrationStrategy(services);
    const entryPaths = getMigrationEntryPaths(config);
    const targets =
      strategy === 'llm' ? extractTargetNames(getConfiguredTargetEntries(config)) : [];

    let selectedCandidates = candidates;
    if (strategy === 'static' && !options.static && !options.files && candidates.length > 0) {
      const selectedPaths = await services.prompts.checkbox({
        message: 'Select files to import:',
        choices: candidates.map((candidate) => ({
          name: `${candidate.path} (${candidate.sizeHuman}, ${candidate.toolName})`,
          value: candidate.path,
          checked: true,
        })),
      });
      if (selectedPaths.length === 0) {
        ConsoleOutput.info('Migration cancelled. No files changed.');
        return;
      }
      selectedCandidates = candidates.filter((candidate) => selectedPaths.includes(candidate.path));
    }

    const facts =
      strategy === 'static' ? await readProjectFacts(entryPaths, config, services) : undefined;
    const project = facts && (await foreign?.read(targetsAfter(foreign, config), facts));
    const planned: PlannedFile[] = facts
      ? await createStaticMigrationWrites(
          selectedCandidates,
          config,
          entryPaths,
          { facts, onlyFor: rulePlan.onlyFor, dryRun: options.dryRun },
          services,
          project
        )
      : createLlmMigrationWrites(
          withoutTargetLists(selectedCandidates, rulePlan),
          targets,
          entryPaths
        );
    const writes = await onCurrentFiles(planned, services);
    if (foreign && strategy === 'llm') printRulesOnly(foreign);
    if (foreign) printForeignNotes(foreign);
    if (project) {
      printForeignNotes({ notes: [...project.notes, ...folderMentions(project, planned)] });
    }

    if (!isGitRepo(services)) {
      ConsoleOutput.warn('Not a git repository. Changes are not version-controlled.');
    }

    const existingPaths = writes
      .map((write) => write.path)
      .filter((path) => services.fs.existsSync(path));
    let shouldBackup = options.backup === true;
    if (
      !options.dryRun &&
      !shouldBackup &&
      !options.static &&
      !options.llm &&
      existingPaths.length > 0
    ) {
      shouldBackup = await services.prompts.confirm({
        message: 'Back up files that will be updated?',
        default: !isGitRepo(services),
      });
    }
    if (!options.dryRun && shouldBackup && existingPaths.length > 0) {
      for (const path of existingPaths) {
        await assertSafeWritePath(path, services);
      }
      const result = await createBackup(existingPaths, services);
      ConsoleOutput.info(`Backup created: ${result.dir}`);
    }

    const spinner = createSpinner(
      options.dryRun ? 'Planning migration...' : 'Applying migration...'
    ).start();
    const overwritableEntries = new Set(entryPaths);
    const result = await executeWritePlan(writes, services, {
      dryRun: options.dryRun,
      force: options.force === true || shouldBackup,
      canOverwrite: (path) => strategy === 'static' && overwritableEntries.has(path),
      trustsMarker: () => strategy !== 'static',
    });

    spinner.succeed(options.dryRun ? 'Migration plan ready' : 'Migration complete');
    printWriteSummary(result, options.dryRun === true);
    if (facts && isWhole) printWarnings(await staleNotes(writes, services));
    if (options.dryRun) return;
    if (facts && facts.problem === undefined) {
      printWarnings(await lostLines(rulesOf(writes), entryPaths, config, services));
    }

    if (strategy === 'llm') {
      const prompt = writes.find((write) => write.path === '.promptscript/migration-prompt.md');
      if (prompt) {
        const promptContent = prompt.content
          .toString()
          .replace(/^<!-- PromptScript migration prompt - do not edit -->\n\n/, '');
        if (options.llm) {
          console.log(promptContent);
        } else if (copyToClipboard(promptContent)) {
          ConsoleOutput.success('Migration prompt copied to clipboard');
        }
      }
    }

    ConsoleOutput.newline();
    const { validate, compile } = nextCommands(config, entryPaths);
    const checks = [`Run: ${validate} --strict`, `Run: ${compile} --dry-run`];
    if (project) {
      const isOld = hasOldFiles(project, detection.outputs, services);
      ConsoleOutput.stats('Next steps:');
      const places = placesIn(entryPaths);
      printSteps(nextSteps(project, { checks, hasOldFiles: isOld, compile, places }));
    } else {
      for (const check of checks) ConsoleOutput.muted(check);
    }
  } catch (error) {
    if (error instanceof Error && error.name === 'ExitPromptError') {
      ConsoleOutput.info('Migration cancelled. No files changed.');
      return;
    }
    ConsoleOutput.error(
      `Migration failed: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exitCode = 1;
  }
}

function validateOptions(options: MigrateOptions): void {
  if (options.static && options.llm) {
    throw new Error('--static and --llm cannot be used together');
  }
}

function findProjectConfig(services: CliServices): string | undefined {
  const envConfig = process.env['PROMPTSCRIPT_CONFIG'];
  if (envConfig && services.fs.existsSync(envConfig)) {
    return envConfig;
  }
  return CONFIG_FILES.find((path) => services.fs.existsSync(path));
}

function normalizeRequestedPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\.\//, '');
}

function selectRequestedCandidates(
  { migrationCandidates, outputs = [] }: AIToolsDetection,
  requestedFiles: string[] | undefined
): MigrationCandidate[] {
  if (!requestedFiles || requestedFiles.length === 0) {
    return migrationCandidates;
  }
  const candidates = [...migrationCandidates, ...outputs];

  const requested = requestedFiles.map(normalizeRequestedPath);
  const available = new Map(
    candidates.map((candidate) => [normalizeRequestedPath(candidate.path), candidate])
  );
  const missing = requested.filter((path) => !available.has(path));
  if (missing.length > 0) {
    throw new Error(`Requested migration files were not detected: ${missing.join(', ')}`);
  }

  return Array.from(new Set(requested)).map((path) => available.get(path) as MigrationCandidate);
}

async function readProjectConfig(
  configPath: string,
  services: CliServices
): Promise<PromptScriptConfig> {
  const content = await services.fs.readFile(configPath, 'utf-8');
  const config = parseConfigYaml(content) as PromptScriptConfig | null;
  if (
    !config ||
    typeof config !== 'object' ||
    typeof config.id !== 'string' ||
    config.id.trim().length === 0 ||
    typeof config.syntax !== 'string' ||
    config.syntax.trim().length === 0 ||
    !hasValidTargetSource(config)
  ) {
    throw new Error(
      `${configPath} must contain id, syntax, and either non-empty targets or build profiles with non-empty targets before migration`
    );
  }
  return config;
}

function isValidTargetEntry(target: unknown): target is TargetEntry {
  if (typeof target === 'string') {
    return target.trim().length > 0;
  }
  if (target === null || typeof target !== 'object' || Array.isArray(target)) {
    return false;
  }

  const entries = Object.entries(target);
  if (entries.length === 0) {
    return false;
  }
  return entries.every(
    ([name, targetConfig]) => name.trim().length > 0 && isTargetConfig(targetConfig)
  );
}

function isValidTargetList(targets: unknown): targets is TargetEntry[] {
  return Array.isArray(targets) && targets.length > 0 && targets.every(isValidTargetEntry);
}

function hasValidTargetSource(config: PromptScriptConfig): boolean {
  const rootTargets: unknown = config.targets;
  const hasRootTargets = isValidTargetList(rootTargets);
  if (
    rootTargets !== undefined &&
    (!Array.isArray(rootTargets) || (rootTargets.length > 0 && !hasRootTargets))
  ) {
    return false;
  }

  const builds: unknown = config.builds;
  if (builds === undefined) {
    return hasRootTargets;
  }
  if (builds === null || typeof builds !== 'object' || Array.isArray(builds)) {
    return false;
  }

  const profiles = Object.values(builds as Record<string, unknown>);
  let hasProfileTargets = false;
  for (const profile of profiles) {
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
      return false;
    }
    const targets = (profile as { targets?: unknown }).targets;
    if (targets === undefined) {
      if (!hasRootTargets) {
        return false;
      }
      continue;
    }
    if (!isValidTargetList(targets)) {
      return false;
    }
    hasProfileTargets = true;
  }
  return hasRootTargets || hasProfileTargets;
}

function getConfiguredTargetEntries(config: PromptScriptConfig): TargetEntry[] {
  const entries: TargetEntry[] = Array.isArray(config.targets) ? [...config.targets] : [];
  for (const profile of Object.values(config.builds ?? {})) {
    if (profile && typeof profile === 'object' && Array.isArray(profile.targets)) {
      entries.push(...profile.targets);
    }
  }
  return entries;
}

/** The commands for the next steps. Without targets at the top only the builds can compile. */
function nextCommands(
  { targets, builds = {} }: PromptScriptConfig,
  entryPaths: readonly string[]
): { validate: string; compile: string } {
  const isOnlyBuilds = !targets?.length && Object.keys(builds).length > 0;
  if (!isOnlyBuilds) return { validate: 'prs validate', compile: 'prs compile' };
  return {
    validate: `prs validate ${entryPaths.map(shellPath).join(' ')}`,
    compile: 'prs compile --all-builds',
  };
}

/** The line which imports the file of `prs import`, for each entry file of a project. */
async function importPlaces(
  configPath: string | undefined,
  services: CliServices
): Promise<ImportPlace[]> {
  if (!configPath) return [];
  return placesIn(getMigrationEntryPaths(await readProjectConfig(configPath, services)));
}

function placesIn(entryPaths: readonly string[]): ImportPlace[] {
  return entryPaths.map((entry) => ({
    use: toUsePath(entry, '.promptscript/<name>/imported.prs'),
    entry,
  }));
}

function getMigrationEntryPaths(config: PromptScriptConfig): string[] {
  const input: unknown = config.input;
  if (
    input !== undefined &&
    (input === null || typeof input !== 'object' || Array.isArray(input))
  ) {
    throw new Error('config.input must be an object');
  }
  const configuredEntry =
    input && typeof input === 'object' ? (input as { entry?: unknown }).entry : undefined;
  if (
    configuredEntry !== undefined &&
    (typeof configuredEntry !== 'string' || configuredEntry.trim().length === 0)
  ) {
    throw new Error('config.input.entry must be a non-empty string');
  }

  for (const [buildName, profile] of Object.entries(config.builds ?? {})) {
    const profileEntry: unknown = profile.entry;
    if (
      profileEntry !== undefined &&
      (typeof profileEntry !== 'string' || profileEntry.trim().length === 0)
    ) {
      throw new Error(`config.builds.${buildName}.entry must be a non-empty string`);
    }
  }

  return getEffectiveEntryPaths(config).map(validateProjectPath);
}

function extractTargetNames(targets: TargetEntry[]): AIToolTarget[] {
  const names: AIToolTarget[] = [];
  for (const target of targets) {
    if (typeof target === 'string') {
      names.push(target);
      continue;
    }
    for (const [name, config] of Object.entries(target)) {
      if (config?.enabled !== false) {
        names.push(name);
      }
    }
  }
  return Array.from(new Set(names));
}

async function createStaticMigrationWrites(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  entryPaths: string[],
  context: RuleContext,
  services: CliServices,
  foreign?: ForeignProject
): Promise<PlannedFile[]> {
  const { facts } = context;
  const targets = parseTargetEntries(getConfiguredTargetEntries(config));
  if (entryPaths.some((entryPath) => entryPath.startsWith(`${MIGRATED_DIR}/`))) {
    throw new Error('Project entries cannot be inside the reserved migration output directory');
  }
  const { blocks, copies } = await foreignParts(foreign, targets, config, facts, services);
  const { rules, inMainFile } =
    candidates.length > 0
      ? await importedRules(candidates, config, targets, context, services)
      : { rules: [], inMainFile: [] };
  if (foreign) addOldFileSteps(foreign, targets, inMainFile);
  const files = [...rules, ...blocks];
  const hasTargetLists = foreign?.hasTargetLists === true && copies.length > 0;
  const copiesSyntax = syntaxOfCopies(copies.map(({ path }) => path));

  // The validator reads the syntax version of the entry, and the new blocks can need a newer one
  const needed = raisedSyntax(
    hasTargetLists ? TARGET_LIST_SYNTAX : copiesSyntax,
    neededSyntax(files.map(({ content }) => content))
  );
  await assertRaiseKeepsMeaning(entryPaths, needed, services);
  const writes: PlannedWrite[] = [...files];
  const imported = [
    ...(rules.length > 0 ? [`${MIGRATED_DIR}/project.prs`] : []),
    ...blocks.map(({ path }) => path),
  ];
  // Copies alone need no entry, but one which is there has to allow them
  const isEntryNeeded = files.length > 0 || hasTargetLists;
  for (const entryPath of entryPaths) {
    if (!isEntryNeeded && !services.fs.existsSync(entryPath)) continue;
    const usePaths = imported.map((path) => toUsePath(entryPath, path));
    const content = await migratedEntry(entryPath, usePaths, config, needed, services);
    if (content !== undefined) writes.push({ path: entryPath, ...content });
  }

  return [...deduplicateWrites(writes), ...copies];
}

/** The blocks of another tool as files, and the copies which they and its config allow. */
async function foreignParts(
  foreign: ForeignProject | undefined,
  targets: ParsedTarget[],
  config: PromptScriptConfig,
  facts: ProjectFacts,
  services: CliServices
): Promise<{ blocks: PlannedWrite[]; copies: PlannedFile[] }> {
  if (!foreign) return { blocks: [], copies: [] };
  const warnings = [...missingTargets(foreign, targets), ...(await folderNotes(targets, services))];
  const allowed = withoutOffKinds(foreign, targets, warnings);
  const { files } = withoutUnlimitedAgents(allowed, targets, warnings);
  const written = { ...foreign, files };
  warnings.push(
    ...versionNotes(written, targets),
    ...unwrittenNotes(written, targets),
    ...sharedOutputNotes(written, targets),
    ...(await installedSkillNotes(written, targets, services))
  );
  const blocks = withoutOwnEntries(foreign.blocks, facts, warnings);
  printWarningsWithLines(permissionWarnings(foreign.toolName, foreign.permissions, targets));
  printWarnings(warnings);
  return {
    copies: [...files, ...filesOfBlocks(blocks)],
    blocks: blockFiles(blocks, config.id, config.syntax),
  };
}

/** Whether a project of another tool holds anything that is not a rule file. */
function hasExtras(foreign: ForeignProject): boolean {
  return foreign.files.length + foreign.blocks.length > 0 || foreign.permissions !== undefined;
}

/** The targets which the project has after the migration. A config stays as it is. */
function targetsAfter(foreign: ForeignSource, config: PromptScriptConfig | undefined): string[] {
  return targetNames(config ? { targets: getConfiguredTargetEntries(config) } : foreign);
}

/** What `init` takes when neither a config nor the other tool names a target. */
async function targetsOfInit({ detected, foreign }: AIToolsDetection): Promise<string[]> {
  const offTargets = foreign?.offTargets ?? [];
  return (
    defaultTargets(await loadUserAndSystemConfig(), offTargets) ??
    detected.filter((name) => !offTargets.includes(name))
  );
}

/** The config stays as it is, so the user adds the other targets. */
function missingTargets(foreign: ForeignProject, targets: ParsedTarget[]): string[] {
  const configured = new Set(targets.map(({ name }) => name));
  const missing = targetNames(foreign).filter((name) => !configured.has(name));
  if (missing.length === 0) return [];
  return [
    `${foreign.toolName} also wrote files for ${missing.join(', ')}. ` +
      'Add these targets to promptscript.yaml if you need them.',
  ];
}

/** The rules among the planned files. */
function rulesOf(writes: readonly PlannedFile[]): PlannedWrite[] {
  const isRules = ({ path }: PlannedFile): boolean =>
    path.startsWith(`${MIGRATED_DIR}/`) && !BLOCK_NAMES.some((name) => path === blockPath(name));
  return writes.filter(isRules).map(({ path, content }) => ({ path, content: content.toString() }));
}

/** Say where the text went, or that nobody knows whether the project keeps it. */
function movedNotes(blockFor: Record<string, string>, { problem }: ProjectFacts): string[] {
  if (problem !== undefined) {
    return [
      `The project does not resolve, so it is not known whether it keeps all imported rules: ` +
        `${problem}. Run prs validate, then run prs migrate again.`,
    ];
  }
  return Object.entries(blockFor).map(
    ([from, to]) =>
      `The project has @${from} in a shape which takes no other text, so the text for it is in ` +
      `@${to} of ${MIGRATED_DIR}.`
  );
}

/** What is known about the project and about the targets of the rules. */
interface RuleContext {
  facts: ProjectFacts;
  onlyFor: RulePlan['onlyFor'];
  dryRun?: boolean;
}

interface ImportedRules {
  /** The `.prs` files, with their entry `project.prs` */
  rules: PlannedWrite[];
  /** The sources whose text goes to the main file of each target */
  inMainFile: string[];
}

async function importedRules(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  targets: ParsedTarget[],
  { facts, onlyFor, dryRun }: RuleContext,
  services: CliServices
): Promise<ImportedRules> {
  const paths = candidates.map((candidate) => resolve(services.cwd, candidate.path));
  const options = {
    projectName: config.id,
    syntaxVersion: config.syntax || getLatestSyntaxVersion(),
    takenGuards: facts.names('guards'),
    onlyFor: byFullPath(onlyFor, services.cwd),
  };
  const planned = await importMultipleFiles(paths, options);
  const blockFor = blocksForText([...planned.files.values()], facts);
  const result =
    Object.keys(blockFor).length > 0
      ? await importMultipleFiles(paths, { ...options, blockFor })
      : planned;
  assertCompleteImport(result, candidates.length);
  printWarnings([
    ...movedNotes(blockFor, facts),
    ...otherWarnings(result.warnings, result.perFileReports),
    ...scopedRuleWarning(result.scopedRules, services.cwd, targets),
  ]);
  const block = blockFor['context'] ?? 'context';
  const path = `${MIGRATED_DIR}/${fileWithBlock(result.files, block)}`;
  printTextSections(result.perFileReports, { block, ...(dryRun ? {} : { path }) });
  if (!result.files.get('project.prs')) {
    throw new Error('Importer did not produce a project entry file');
  }
  const rules = [...result.files].map(([fileName, content]) => {
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new Error(`Importer returned unsafe output path: ${fileName}`);
    }
    return { path: `${MIGRATED_DIR}/${fileName}`, content: markedMigration(content) };
  });
  const sources = candidates.map(({ path }) => path);
  return { rules, inMainFile: rulesInMainFile(sources, result.scopedRules, services.cwd) };
}

/** The new text of an entry that imports the migrated files, or undefined to leave it. */
async function migratedEntry(
  entryPath: string,
  usePaths: string[],
  config: PromptScriptConfig,
  needed: string,
  services: CliServices
): Promise<Omit<PlannedWrite, 'path'> | undefined> {
  if (!services.fs.existsSync(entryPath)) {
    return { content: newEntry(config.id, raisedSyntax(config.syntax, needed), usePaths) };
  }

  const existing = await services.fs.readFile(entryPath, 'utf-8');
  const upgraded = withNeededSyntax(existing, entryPath, needed);
  const changed = withImports(upgraded, entryPath, usePaths);
  if (changed === existing) return undefined;
  return { content: changed, before: existing };
}

/**
 * Declaration order came in syntax 1.5.0. Stop when an entry is older than that and the
 * migrated text needs a version which has it.
 */
async function assertRaiseKeepsMeaning(
  entryPaths: string[],
  needed: string,
  services: CliServices
): Promise<void> {
  const ordered = getMinimumVersionForFeature(SYNTAX_FEATURES.ORDERED_OPERATIONS)!;
  if (compareVersions(needed, ordered) < 0) return;
  for (const path of entryPaths) {
    if (!services.fs.existsSync(path)) continue;
    const content = await services.fs.readFile(path, 'utf-8');
    const declared = readDeclaredSyntax(content, path);
    const reason = tooOld(declared, ordered) ?? withoutLists(content, declared, needed);
    if (reason) {
      const advice = declared
        ? `From syntax ${ordered} a program is read in another way, so raising the version can ` +
          `change the output. Raise the version in ${path}, check the compiled output ` +
          '(prs compile --dry-run), then run prs migrate again.'
        : `Fix the errors in ${path}, then run prs migrate again.`;
      throw new Error(
        `Nothing was written. The migrated text needs syntax ${needed}, and ${path} ${reason}. ` +
          advice
      );
    }
  }
}

/**
 * Whether the lists of targets would not count, because nobody can raise the version. Each entry
 * would go to every target then.
 */
function withoutLists(
  content: string,
  declared: DeclaredSyntax | undefined,
  needed: string
): string | undefined {
  const syntax = declared?.syntax;
  if (compareVersions(needed, TARGET_LIST_SYNTAX) < 0 || syntax === undefined) return undefined;
  if (!isValidVersion(syntax)) return `declares the unknown syntax "${syntax}"`;
  if (compareVersions(syntax, needed) >= 0) return undefined;
  const raised = raisedContent(content, syntax, needed, declared?.metaOffset);
  return raised === undefined ? `declares syntax "${syntax}", which cannot be raised` : undefined;
}

/** The entry with this version, or undefined when it can read another way then. */
function raisedContent(
  content: string,
  declared: string,
  target: string,
  metaOffset?: number
): string | undefined {
  // Four quotes in the entry may read another way under a version with long fences
  const longFence = getMinimumVersionForFeature(SYNTAX_FEATURES.LONG_TEXT_FENCE)!;
  if (compareVersions(target, longFence) >= 0 && content.includes('""""')) return undefined;
  return fixSyntaxVersion(content, declared, target, metaOffset) ?? undefined;
}

/** Why an entry cannot take a newer syntax, if it cannot. */
function tooOld(declared: DeclaredSyntax | undefined, ordered: string): string | undefined {
  if (!declared) return 'does not parse';
  const { syntax } = declared;
  if (syntax === undefined) return 'declares no syntax version';
  const older = isValidVersion(syntax) && compareVersions(syntax, ordered) < 0;
  return older ? `declares syntax "${syntax}"` : undefined;
}

/** The entry with a syntax version that allows the blocks and fences of the migrated files. */
function withNeededSyntax(content: string, entryPath: string, needed: string): string {
  const { syntax: declared, metaOffset } = readDeclaredSyntax(content, entryPath) ?? {};
  // An invalid version stays for `prs validate` to report
  if (declared === undefined || !isValidVersion(declared)) return content;
  const target = raisedSyntax(declared, needed);
  if (target === declared) return content;
  const fixed = raisedContent(content, declared, target, metaOffset);
  if (!fixed) {
    ConsoleOutput.warn(`Set syntax "${target}" in ${entryPath}: the migrated text needs it.`);
    return content;
  }
  ConsoleOutput.info(`Syntax ${declared} -> ${target} in ${entryPath}, for the migrated text`);
  return fixed;
}

/** The prompt has no place for the targets of a rule. */
function withoutTargetLists(
  candidates: MigrationCandidate[],
  { onlyFor }: RulePlan
): MigrationCandidate[] {
  const limited = Object.keys(onlyFor);
  if (limited.length === 0) return candidates;
  ConsoleOutput.warn(
    `The prompt does not have the rules for some targets only: ${limited.join(', ')}. Run ` +
      '"prs migrate --static" to take them.'
  );
  return candidates.filter(({ path }) => !limited.includes(path));
}

function createLlmMigrationWrites(
  candidates: MigrationCandidate[],
  targets: AIToolTarget[],
  entryPaths: string[]
): PlannedWrite[] {
  const prompt = generateMigrationPrompt(
    candidates.map((candidate) => ({
      path: candidate.path,
      sizeHuman: candidate.sizeHuman,
      toolName: candidate.toolName,
    })),
    {
      outputDirectory: '.promptscript/migrated',
      existingEntries: entryPaths,
    }
  );

  return deduplicateWrites([
    {
      path: '.promptscript/migration-prompt.md',
      content: `<!-- PromptScript migration prompt - do not edit -->\n\n${prompt}`,
    },
    ...getSkillWrites(targets),
  ]);
}

function validateProjectPath(path: string): string {
  const normalized = normalizeRequestedPath(path);
  if (
    normalized.length === 0 ||
    normalized.startsWith('/') ||
    normalized.startsWith('//') ||
    /^[A-Za-z]:/.test(normalized) ||
    normalized.split('/').includes('..') ||
    !normalized.endsWith('.prs')
  ) {
    throw new Error(`Project entry must be a .prs file inside the project: ${path}`);
  }
  return normalized;
}

function deduplicateWrites(writes: PlannedWrite[]): PlannedWrite[] {
  const byPath = new Map<string, PlannedWrite>();
  for (const write of writes) {
    byPath.set(write.path, write);
  }
  return Array.from(byPath.values());
}

function printWriteSummary(result: WritePlanResult, dryRun: boolean): void {
  ConsoleOutput.newline();
  ConsoleOutput.stats(dryRun ? 'Planned changes:' : 'Changed files:');
  const created = result.created.map(stripControlCharacters);
  const updated = result.updated.map(stripControlCharacters);
  for (const path of created) {
    if (dryRun) {
      ConsoleOutput.dryRun(`create ${path}`);
    } else {
      ConsoleOutput.success(path);
    }
  }
  for (const path of updated) {
    if (dryRun) {
      ConsoleOutput.dryRun(`update ${path}`);
    } else {
      ConsoleOutput.success(`${path} (updated)`);
    }
  }
  for (const path of result.unchanged) {
    ConsoleOutput.unchanged(stripControlCharacters(path));
  }
}
