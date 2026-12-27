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
  withMcpServers,
  type ForeignProject,
} from '../migrate-sources/foreign-project.js';
import { getSkillWrites, initCommand, selectMigrationStrategy } from './init.js';
import { CONFIG_FILES } from '../config/loader.js';
import { parseConfigYaml } from '../config/env-yaml.js';
import { assertCompleteImport } from '../utils/import-result.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';
import { isTargetConfig, parseTargetEntries, type ParsedTarget } from '../utils/target-config.js';
import { scopedRuleWarning } from '../utils/scoped-rules.js';
import { readImports } from '../utils/use-imports.js';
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
    const candidates = selectRequestedCandidates(detection.migrationCandidates, options.files);
    // Named files are all that the user wants
    const foreign = options.files?.length ? undefined : detection.foreign;
    if (candidates.length === 0 && !hasExtras(foreign)) {
      if (foreign) printForeignNotes(foreign, 'static');
      ConsoleOutput.info('No migration candidates found. No files changed.');
      return;
    }

    if (candidates.length === 0 && foreign && options.llm) {
      printForeignNotes(foreign, 'llm');
      return;
    }

    const configPath = findProjectConfig(services);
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

    const writes: PlannedFile[] =
      strategy === 'static'
        ? await createStaticMigrationWrites(
            selectedCandidates,
            config,
            entryPaths,
            services,
            foreign
          )
        : createLlmMigrationWrites(selectedCandidates, targets, entryPaths);
    if (foreign) printForeignNotes(foreign, strategy);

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
    if (foreign && strategy === 'static') printForeignSteps(foreign);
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

function printWarnings(warnings: string[]): void {
  for (const warning of warnings) {
    ConsoleOutput.warn(warning);
  }
}

async function createStaticMigrationWrites(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  entryPaths: string[],
  services: CliServices,
  foreign?: ForeignProject
): Promise<PlannedFile[]> {
  const targets = parseTargetEntries(getConfiguredTargetEntries(config));
  const copies = foreign?.files ?? [];
  const servers = foreign?.mcpServers ?? {};
  if (foreign) printWarnings(missingTargets(foreign, targets));
  if (candidates.length === 0 && Object.keys(servers).length === 0) return copies;

  const files = await importedFiles(candidates, config, targets, services);

  if (entryPaths.some((entryPath) => entryPath.startsWith('.promptscript/migrated/'))) {
    throw new Error('Project entries cannot be inside the reserved migration output directory');
  }
  // A long fence needs a newer syntax, and the validator reads the version of the entry
  const needsLongFence = [...files.values()].some((content) => /^[ \t]*""""/m.test(content));
  if (needsLongFence) await assertRaiseKeepsMeaning(entryPaths, services);
  const writes: PlannedWrite[] = [];
  let importedProject: string | undefined;

  for (const [fileName, content] of files) {
    if (fileName === 'project.prs') {
      importedProject = content;
      continue;
    }
    if (fileName.includes('/') || fileName.includes('\\') || fileName.includes('..')) {
      throw new Error(`Importer returned unsafe output path: ${fileName}`);
    }
    writes.push({
      path: `.promptscript/migrated/${fileName}`,
      content: markMigrationOutput(content),
    });
  }

  if (!importedProject) {
    throw new Error('Importer did not produce a project entry file');
  }

  const migratedProjectPath = '.promptscript/migrated/project.prs';
  writes.push({
    path: migratedProjectPath,
    content: markMigrationOutput(withMcpServers(importedProject, servers)),
  });

  for (const entryPath of entryPaths) {
    const usePath = toUsePath(entryPath, migratedProjectPath);
    const content = await migratedEntry(entryPath, usePath, config, needsLongFence, services);
    if (content !== undefined) writes.push({ path: entryPath, content });
  }

  return [...deduplicateWrites(writes), ...copies];
}

/** Whether a project of another tool holds anything that is not a rule file. */
function hasExtras(foreign: ForeignProject | undefined): boolean {
  if (!foreign) return false;
  const servers = Object.keys(foreign.mcpServers);
  return foreign.files.length > 0 || servers.length > 0;
}

/** The config stays as it is, so the user adds the other targets. */
function missingTargets(foreign: ForeignProject, targets: ParsedTarget[]): string[] {
  const configured = new Set(targets.map(({ name }) => name));
  const missing = parseTargetEntries(foreign.targets)
    .map(({ name }) => name)
    .filter((name) => !configured.has(name));
  if (missing.length === 0) return [];
  return [
    `${foreign.toolName} also wrote files for ${missing.join(', ')}. ` +
      'Add these targets to promptscript.yaml if you need them.',
  ];
}

/** The rules as `.prs` files. Without rules there is only an entry for the servers. */
async function importedFiles(
  candidates: MigrationCandidate[],
  config: PromptScriptConfig,
  targets: ParsedTarget[],
  services: CliServices
): Promise<Map<string, string>> {
  if (candidates.length === 0) {
    const lines = ['@meta {', `  id: ${JSON.stringify(config.id)}`];
    lines.push(`  syntax: ${JSON.stringify(config.syntax)}`, '}', '');
    return new Map([['project.prs', lines.join('\n')]]);
  }
  const result = await importMultipleFiles(
    candidates.map((candidate) => resolve(services.cwd, candidate.path)),
    {
      projectName: config.id,
      syntaxVersion: config.syntax || getLatestSyntaxVersion(),
    }
  );
  assertCompleteImport(result, candidates.length);
  printWarnings([
    ...result.warnings,
    ...scopedRuleWarning(result.scopedRules, services.cwd, targets),
  ]);
  return result.files;
}

/** The new text of an entry that imports the migrated project, or undefined to leave it. */
async function migratedEntry(
  entryPath: string,
  usePath: string,
  config: PromptScriptConfig,
  needsLongFence: boolean,
  services: CliServices
): Promise<string | undefined> {
  const useLine = `@use ${usePath}`;
  if (!services.fs.existsSync(entryPath)) {
    const syntax = needsLongFence ? longFenceSyntax(config.syntax) : config.syntax;
    return [
      '# promptscript-generated: migration',
      '@meta {',
      `  id: ${JSON.stringify(config.id)}`,
      `  syntax: ${JSON.stringify(syntax)}`,
      '}',
      '',
      useLine,
      '',
    ].join('\n');
  }

  const existing = await services.fs.readFile(entryPath, 'utf-8');
  const upgraded = needsLongFence ? withLongFenceSyntax(existing, entryPath) : existing;
  const { uses } = readImports(existing, entryPath);
  if (!uses.some((use) => use.topLevel && use.path === usePath)) {
    return `${upgraded.trimEnd()}\n\n${useLine}\n`;
  }
  return upgraded === existing ? undefined : upgraded;
}

/**
 * An entry of syntax 1.7.0 uses declaration order, which came in 1.5.0. Stop when
 * an entry is older than that.
 */
async function assertRaiseKeepsMeaning(entryPaths: string[], services: CliServices): Promise<void> {
  const ordered = getMinimumVersionForFeature(SYNTAX_FEATURES.ORDERED_OPERATIONS)!;
  for (const path of entryPaths) {
    if (!services.fs.existsSync(path)) continue;
    const declared = readDeclaredSyntax(await services.fs.readFile(path, 'utf-8'), path);
    const reason = tooOld(declared, ordered);
    if (reason) {
      const needed = getMinimumVersionForFeature(SYNTAX_FEATURES.LONG_TEXT_FENCE)!;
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

/** Why an entry cannot take a newer syntax, if it cannot. */
function tooOld(declared: DeclaredSyntax | undefined, ordered: string): string | undefined {
  if (!declared) return 'does not parse';
  const { syntax } = declared;
  if (syntax === undefined) return 'declares no syntax version';
  const older = isValidVersion(syntax) && compareVersions(syntax, ordered) < 0;
  return older ? `declares syntax "${syntax}"` : undefined;
}

function longFenceSyntax(declared: string | undefined): string {
  const minimum = getMinimumVersionForFeature(SYNTAX_FEATURES.LONG_TEXT_FENCE)!;
  return declared && isValidVersion(declared) && compareVersions(declared, minimum) > 0
    ? declared
    : minimum;
}

/** The entry with a syntax version that allows the long fences of the migrated files. */
function withLongFenceSyntax(content: string, entryPath: string): string {
  const { syntax: declared, metaOffset } = readDeclaredSyntax(content, entryPath) ?? {};
  // An invalid version stays for `prs validate` to report
  if (declared === undefined || !isValidVersion(declared)) return content;
  const target = longFenceSyntax(declared);
  if (target === declared) return content;
  // Four quotes in the entry may read another way under the new version
  const fixed = content.includes('""""')
    ? null
    : fixSyntaxVersion(content, declared, target, metaOffset);
  if (!fixed) {
    ConsoleOutput.warn(`Set syntax "${target}" in ${entryPath}: the migrated text needs it.`);
    return content;
  }
  ConsoleOutput.info(`Syntax ${declared} -> ${target} in ${entryPath}, for the migrated text`);
  return fixed;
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

function markMigrationOutput(content: string): string {
  return `# promptscript-generated: migration\n${content}`;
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
