import { dirname, relative, resolve } from 'node:path';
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
  printForeignSteps,
  printRulesOnly,
  targetNames,
  type ForeignProject,
  type ForeignSource,
  type RulePlan,
  byFullPath,
  RULES_FOR_ALL,
} from '../migrate-sources/foreign-project.js';
import {
  filesOfBlocks,
  goneEntries,
  leftEntries,
  replacedEntries,
  withBlocks,
  withoutOwnEntries,
} from '../migrate-sources/foreign-blocks.js';
import {
  editedFiles,
  firstMigration,
  goneRules,
  keptMigrationNotes,
  markedMigration,
  unusedFileNotes,
  withSources,
  type FirstMigration,
} from '../migrate-sources/earlier-migration.js';
import {
  blockPath,
  blocksForText,
  lostLines,
  MIGRATED_DIR,
  readProjectFacts,
  RULES_DIR,
  type ProjectFacts,
} from '../migrate-sources/project-facts.js';
import {
  folderNotes,
  unwrittenNotes,
  versionNotes,
  withoutOffKinds,
  withoutUnlimitedAgents,
} from '../migrate-sources/foreign-targets.js';
import { permissionWarnings } from '../migrate-sources/foreign-permissions.js';
import { getSkillWrites, initCommand, selectMigrationStrategy } from './init.js';
import { CONFIG_FILES } from '../config/loader.js';
import { parseConfigYaml } from '../config/env-yaml.js';
import { assertCompleteImport } from '../utils/import-result.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';
import { isTargetConfig, parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import { scopedRuleWarning } from '../utils/scoped-rules.js';
import { readImports } from '../utils/use-imports.js';
import { neededSyntax, raisedSyntax, TARGET_LIST_SYNTAX } from '../utils/needed-syntax.js';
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

    const detection = await detectAITools(services);
    const found = selectRequestedCandidates(detection.migrationCandidates, options.files);
    // Named files are all that the user wants
    const foreign = options.files?.length ? undefined : detection.foreign;
    const configPath = findProjectConfig(services);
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
    if (candidates.length === 0) {
      const project = await foreign?.read(options.targets ?? targetsAfter(foreign, ownConfig));
      if (!foreign || !project || !hasExtras(project)) {
        if (foreign && project) {
          [foreign, project].forEach(printForeignNotes);
          printWarnings(await goneRules([], services));
          printWarnings(await leftEntries(project, [], services));
        }
        ConsoleOutput.info('No migration candidates found. No files changed.');
        return;
      }
      if (options.llm) {
        printRulesOnly(foreign);
        return;
      }
    }

    if (!configPath) {
      await initCommand(
        {
          _forceMigrate: true,
          _forceLlm: options.llm === true,
          _migrateFiles: candidates.map((candidate) => candidate.path),
          _migrateRulesOnly: foreign === undefined,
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

    // Named files are a part of the rules, so they do not replace all of them
    const first = await firstMigration(entryPaths, services);
    const isReplaced =
      first?.edited.length === 0 && !options.files?.length && selectedCandidates.length > 0;
    const replaces = first && isReplaced ? first : undefined;
    const facts =
      strategy === 'static'
        ? await readProjectFacts(entryPaths, config, services, replaces?.files)
        : undefined;
    const project = facts && (await foreign?.read(targetsAfter(foreign, config), facts));
    const writes: PlannedFile[] = facts
      ? await createStaticMigrationWrites(
          selectedCandidates,
          config,
          entryPaths,
          { facts, onlyFor: rulePlan.onlyFor },
          services,
          project,
          replaces
        )
      : createLlmMigrationWrites(
          withoutTargetLists(selectedCandidates, rulePlan),
          targets,
          entryPaths
        );
    if (foreign && strategy === 'llm') printRulesOnly(foreign);
    if (foreign && project) [foreign, project].forEach(printForeignNotes);
    if (first && !replaces && strategy === 'static') {
      const sources = selectedCandidates.map(({ path }) => normalizeRequestedPath(path));
      printWarnings(keptMigrationNotes(first, sources));
    }
    if (!options.force && !options.backup) await assertNotEdited(writes, services);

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
    });

    if (options.dryRun) {
      spinner.succeed('Migration plan ready');
      printWriteSummary(result, true);
      return;
    }

    spinner.succeed('Migration complete');
    printWriteSummary(result, false);
    if (facts && facts.problem === undefined) {
      const rules = rulesOf(writes, replaces ? RULES_DIR : MIGRATED_DIR);
      printWarnings(await lostLines(rules, entryPaths, config, services));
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
    ConsoleOutput.muted('Run: prs validate --strict');
    ConsoleOutput.muted('Run: prs compile --dry-run');
    if (project) printForeignSteps(project);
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
  candidates: MigrationCandidate[],
  requestedFiles: string[] | undefined
): MigrationCandidate[] {
  if (!requestedFiles || requestedFiles.length === 0) {
    return candidates;
  }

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

/** Stop before a file of an earlier migration is replaced which the user has edited. */
async function assertNotEdited(writes: PlannedFile[], services: CliServices): Promise<void> {
  const migrated = writes.map(({ path }) => path).filter((path) => path.startsWith(MIGRATED_DIR));
  const edited = await editedFiles(migrated, services);
  if (edited.length === 0) return;
  throw new Error(
    `Nothing was written. These files of an earlier migration were edited since: ${edited.join(', ')}. ` +
      'Move your text to a file of your own, or use --force or --backup to replace them.'
  );
}

function printWarnings(warnings: string[]): void {
  for (const warning of warnings) {
    ConsoleOutput.warn(warning);
  }
}

async function createStaticMigrationWrites(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  entryPaths: string[],
  context: RuleContext,
  services: CliServices,
  foreign?: ForeignProject,
  replaces?: FirstMigration
): Promise<PlannedFile[]> {
  const { facts } = context;
  const targets = parseTargetEntries(getConfiguredTargetEntries(config));
  if (entryPaths.some((entryPath) => entryPath.startsWith(`${MIGRATED_DIR}/`))) {
    throw new Error('Project entries cannot be inside the reserved migration output directory');
  }
  const { blocks, copies } = await foreignParts(foreign, targets, config, facts, services);
  const folder = replaces ? RULES_DIR : MIGRATED_DIR;
  const rules =
    candidates.length > 0
      ? await importedRules(candidates, config, targets, context, services, folder)
      : [];
  if (foreign || rules.length > 0) {
    const sources = candidates.map(({ path }) => normalizeRequestedPath(path));
    printWarnings(await goneRules(sources, services, `${folder}/project.prs`));
  }
  if (replaces) {
    if (foreign) printWarnings(await replacedEntries(foreign, entryPaths[0]!, services));
    const paths = rules.map(({ path }) => path);
    printWarnings(unusedFileNotes(replaces, paths));
  }
  const hasTargetLists = foreign?.hasTargetLists === true && copies.length > 0;
  if (rules.length === 0 && blocks.length === 0 && !hasTargetLists) return copies;

  // The validator reads the syntax version of the entry, and the new blocks can need a newer one
  const needed = raisedSyntax(
    hasTargetLists ? TARGET_LIST_SYNTAX : undefined,
    neededSyntax([...rules, ...blocks].map(({ content }) => content))
  );
  await assertRaiseKeepsMeaning(entryPaths, needed, services);
  const files = [...rules, ...blocks];
  if (replaces) return [...replacingWrites(files, blocks, config, needed), ...copies];
  const writes: PlannedWrite[] = files.map(({ path, content }) => ({
    path,
    content: markedMigration(content),
  }));

  const imported = [
    ...(rules.length > 0 ? [`${MIGRATED_DIR}/project.prs`] : []),
    ...blocks.map(({ path }) => path),
  ];
  for (const entryPath of entryPaths) {
    const usePaths = imported.map((path) => toUsePath(entryPath, path));
    const content = await migratedEntry(entryPath, usePaths, config, needed, services);
    if (content !== undefined) writes.push({ path: entryPath, content });
  }

  return [...deduplicateWrites(writes), ...copies];
}

/** The files of the migration which made the project, where its entry has the new imports too. */
function replacingWrites(
  files: PlannedWrite[],
  blocks: PlannedWrite[],
  config: PromptScriptConfig,
  needed: string
): PlannedWrite[] {
  const entry = `${RULES_DIR}/project.prs`;
  const usePaths = blocks.map(({ path }) => toUsePath(entry, path));
  return files.map(({ path, content }) => ({
    path,
    content: markedMigration(
      path === entry ? (withImports(content, entry, usePaths, needed) ?? content) : content
    ),
  }));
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
  const warnings = [
    ...missingTargets(foreign, targets),
    ...permissionWarnings(foreign.toolName, foreign.permissions, targets),
    ...(await folderNotes(targets, services)),
  ];
  const allowed = withoutOffKinds(foreign, targets, warnings);
  const { files } = withoutUnlimitedAgents(allowed, targets, warnings);
  const written = { ...foreign, files };
  warnings.push(...versionNotes(written, targets), ...unwrittenNotes(written, targets));
  const blocks = withoutOwnEntries(foreign.blocks, facts, warnings);
  for (const block of blocks) {
    warnings.push(...(await goneEntries(foreign.toolName, block, services)));
  }
  warnings.push(...(await leftEntries(foreign, blocks, services)));
  printWarnings(warnings);
  return {
    copies: [...files, ...filesOfBlocks(blocks)],
    blocks: blocks.map((block) => {
      const body = withBlocks('', [block]);
      return { path: blockPath(block.name), content: withMeta(body, config, neededSyntax([body])) };
    }),
  };
}

function withMeta(body: string, config: PromptScriptConfig, needed: string): string {
  const syntax = raisedSyntax(config.syntax, needed);
  const id = JSON.stringify(config.id);
  return `@meta {\n  id: ${id}\n  syntax: ${JSON.stringify(syntax)}\n}\n\n${body.trimStart()}`;
}

/** Whether a project of another tool holds anything that is not a rule file. */
function hasExtras(foreign: ForeignProject): boolean {
  return foreign.files.length + foreign.blocks.length > 0 || foreign.permissions !== undefined;
}

/** The targets which the project has after the migration. A config stays as it is. */
function targetsAfter(foreign: ForeignSource, config: PromptScriptConfig | undefined): string[] {
  return targetNames(config ? { targets: getConfiguredTargetEntries(config) } : foreign);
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

/** The rules among the planned files, by the folder which they go to. */
function rulesOf(writes: readonly PlannedFile[], folder: string): PlannedWrite[] {
  const isRules = ({ path }: PlannedFile): boolean =>
    path.startsWith(`${folder}/`) &&
    path.endsWith('.prs') &&
    ![blockPath('mcpServers'), blockPath('hooks')].includes(path);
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
}

/** The rules as `.prs` files, with their entry `project.prs`. */
async function importedRules(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  targets: ParsedTarget[],
  { facts, onlyFor }: RuleContext,
  services: CliServices,
  folder: string
): Promise<PlannedWrite[]> {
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
    ...result.warnings,
    ...scopedRuleWarning(result.scopedRules, services.cwd, targets),
  ]);
  if (!result.files.get('project.prs')) {
    throw new Error('Importer did not produce a project entry file');
  }
  const sources = candidates.map(({ path }) => normalizeRequestedPath(path));
  return [...result.files].map(([fileName, content]) => {
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new Error(`Importer returned unsafe output path: ${fileName}`);
    }
    const text = fileName === 'project.prs' ? withSources(content, sources) : content;
    return { path: `${folder}/${fileName}`, content: text };
  });
}

/** The new text of an entry that imports the migrated files, or undefined to leave it. */
async function migratedEntry(
  entryPath: string,
  usePaths: string[],
  config: PromptScriptConfig,
  needed: string,
  services: CliServices
): Promise<string | undefined> {
  if (!services.fs.existsSync(entryPath)) {
    return [
      '# promptscript-generated: migration',
      '@meta {',
      `  id: ${JSON.stringify(config.id)}`,
      `  syntax: ${JSON.stringify(raisedSyntax(config.syntax, needed))}`,
      '}',
      '',
      ...usePaths.map((path) => `@use ${path}`),
      '',
    ].join('\n');
  }

  return withImports(await services.fs.readFile(entryPath, 'utf-8'), entryPath, usePaths, needed);
}

/** The entry with the imports and the syntax version which it needs, or undefined to leave it. */
function withImports(
  existing: string,
  entryPath: string,
  usePaths: string[],
  needed: string
): string | undefined {
  const upgraded = withNeededSyntax(existing, entryPath, needed);
  const { uses } = readImports(existing, entryPath);
  const missing = usePaths.filter((path) => !uses.some((use) => use.topLevel && use.path === path));
  if (missing.length > 0) {
    const lines = missing.map((path) => `@use ${path}`).join('\n');
    return `${upgraded.trimEnd()}\n\n${lines}\n`;
  }
  return upgraded === existing ? undefined : upgraded;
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

function toUsePath(entryPath: string, targetPath: string): string {
  const withoutExtension = targetPath.replace(/\.prs$/, '');
  const path = relative(dirname(entryPath), withoutExtension).replace(/\\/g, '/');
  return path.startsWith('./') || path.startsWith('../') ? path : `./${path}`;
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
  for (const path of result.created) {
    if (dryRun) {
      ConsoleOutput.dryRun(`create ${path}`);
    } else {
      ConsoleOutput.success(path);
    }
  }
  for (const path of result.updated) {
    if (dryRun) {
      ConsoleOutput.dryRun(`update ${path}`);
    } else {
      ConsoleOutput.success(`${path} (updated)`);
    }
  }
  for (const path of result.unchanged) {
    ConsoleOutput.unchanged(path);
  }
}
