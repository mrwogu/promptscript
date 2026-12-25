import { resolve, join, relative } from 'node:path';
import { existsSync, readFileSync, writeFileSync, readdirSync, realpathSync } from 'node:fs';
import type { ValidateOptions } from '../types.js';
import type { CompileResult } from '@promptscript/compiler';
import { findConfigFile, loadEffectiveConfig } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import { Compiler } from '@promptscript/compiler';
import { resolveRegistryPath } from '../utils/registry-resolver.js';
import { buildValidatorConfig } from '../utils/validator-config.js';
import {
  getMinimumVersionForBlock,
  getMinimumVersionForFeature,
  getSyntaxFeatureUsages,
  compareVersions,
  isValidLockfile,
  PSError,
  type Lockfile,
  type Logger,
  type PromptScriptConfig,
  type ValidateLocationV1,
  type ValidateReportV1,
  type Program,
} from '@promptscript/core';
import { openLockfile } from '../utils/lock-credentials.js';
import { collectResolverWarnings, printResolverWarnings } from '../utils/resolver-warnings.js';
import { maskLongFences, parse } from '@promptscript/parser';
import { Resolver, type ResolverOptions } from '@promptscript/resolver';
import { isValidSemver } from '@promptscript/validator';
import { parseYaml } from '../utils/yaml.js';
import { outputRoot, projectResolverOptions } from '../utils/project-config.js';
import { trackSkillSources } from '../utils/skill-sources.js';
import { getEffectiveEntryPaths } from '../utils/build-profile.js';

const PS_CODE = /^PS\d{3,4}$/;

type ValidationResult = Pick<CompileResult, 'errors' | 'warnings'>;

function isEscaped(content: string, index: number): boolean {
  let backslashes = 0;
  for (let cursor = index - 1; cursor >= 0 && content[cursor] === '\\'; cursor--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function findMetaBrace(content: string, metaStart: number): number {
  let inComment = false;
  for (let index = metaStart + '@meta'.length; index < content.length; index++) {
    const ch = content[index];
    if (inComment) {
      if (ch === '\n' || ch === '\r') inComment = false;
      continue;
    }
    if (ch === '#') {
      inComment = true;
      continue;
    }
    if (ch === '{') return index;
  }
  return -1;
}

/**
 * Print validation errors.
 */
function printValidationErrors(errors: ValidationResult['errors']): void {
  if (errors.length === 0) return;

  console.log(`Errors (${errors.length}):`);
  for (const err of errors) {
    ConsoleOutput.error(err.message);
    if (err.location) {
      ConsoleOutput.muted(`at ${err.location.file}:${err.location.line}:${err.location.column}`);
    }
  }
  ConsoleOutput.newline();
}

/**
 * Print validation warnings.
 */
function printValidationWarnings(warnings: ValidationResult['warnings'], strict: boolean): void {
  if (warnings.length === 0) return;

  const warningLabel = strict ? 'Errors (--strict)' : 'Warnings';
  console.log(`${warningLabel} (${warnings.length}):`);

  for (const warn of warnings) {
    const printFn = strict ? ConsoleOutput.error : ConsoleOutput.warning;
    printFn(`${warn.ruleId}: ${warn.message}`);

    if (warn.location) {
      ConsoleOutput.muted(`at ${warn.location.file}:${warn.location.line}:${warn.location.column}`);
    }
    if (warn.suggestion) {
      ConsoleOutput.muted(`suggestion: ${warn.suggestion}`);
    }
  }
  ConsoleOutput.newline();
}

/**
 * Handle entry file not found error.
 */
function handleEntryNotFound(
  entryPath: string,
  isJsonFormat: boolean,
  spinner: ReturnType<typeof createSpinner>
): void {
  if (isJsonFormat) {
    outputJsonResult(createValidateReport(false, [{ message: `File not found: ${entryPath}` }]));
  } else {
    spinner.fail('Entry file not found');
    ConsoleOutput.error(`File not found: ${entryPath}`);
    ConsoleOutput.muted('Run: prs init');
  }
  process.exitCode = 1;
}

/**
 * Output validation results in text format.
 */
function outputTextResult(
  result: ValidationResult,
  failed: boolean,
  strict: boolean,
  resolverWarnings: readonly string[],
  spinner: ReturnType<typeof createSpinner>
): void {
  if (failed) {
    spinner.fail('Validation failed');
  } else {
    spinner.succeed('Validation successful');
  }

  ConsoleOutput.newline();

  printValidationErrors(result.errors);
  printValidationWarnings(result.warnings, strict);
  printResolverWarnings(resolverWarnings);

  // Summary
  const issues = result.errors.length + result.warnings.length + resolverWarnings.length;
  if (issues === 0) {
    ConsoleOutput.success('No issues found');
  }
}

/**
 * Build a validate report with its version marker and counts.
 */
function createValidateReport(
  success: boolean,
  errors: ValidateReportV1['errors'],
  warnings: ValidateReportV1['warnings'] = [],
  resolverWarnings: readonly string[] = []
): ValidateReportV1 {
  return {
    $schema: 'https://getpromptscript.dev/schema/validate-report/v1.json',
    version: 1,
    success,
    errors,
    warnings,
    ...(resolverWarnings.length > 0 ? { resolverWarnings: [...resolverWarnings] } : {}),
    summary: { errorCount: errors.length, warningCount: warnings.length },
  };
}

/**
 * Keep only the location fields the report schema allows.
 */
function toLocation(location?: ValidateLocationV1): ValidateLocationV1 | undefined {
  if (!location) return undefined;
  return {
    file: location.file,
    line: location.line,
    column: location.column,
    offset: location.offset,
  };
}

/**
 * Convert compile result to the validate report.
 */
function toJsonOutput(
  result: ValidationResult,
  success: boolean,
  resolverWarnings: readonly string[]
): ValidateReportV1 {
  return createValidateReport(
    success,
    result.errors.map((e) => ({
      code: PS_CODE.test(e.code) ? e.code : undefined,
      ...(e.causeCode && PS_CODE.test(e.causeCode) ? { cause: e.causeCode } : {}),
      message: e.message,
      location: toLocation(e.location),
    })),
    result.warnings.map((w) => ({
      ruleId: w.ruleId,
      message: w.message,
      suggestion: w.suggestion,
      location: toLocation(w.location),
    })),
    resolverWarnings
  );
}

/**
 * Replace syntax version within the @meta block only.
 * Returns the modified content, or null if no change needed.
 */
export function fixSyntaxVersion(
  content: string,
  currentVersion: string,
  targetVersion: string,
  metaOffset?: number
): string | null {
  try {
    if (compareVersions(targetVersion, currentVersion) <= 0) return null;
  } catch {
    return null;
  }

  // Same offsets as `content`, so this scan only has to know `"""`.
  const scan = maskLongFences(content);
  const metaStart = metaOffset ?? scan.indexOf('@meta');
  if (metaStart < 0 || !scan.startsWith('@meta', metaStart)) return null;

  const braceStart = findMetaBrace(scan, metaStart);
  if (braceStart === -1) return null;

  let depth = 1;
  let inString = false;
  let inTextBlock = false;
  let inComment = false;

  for (let index = braceStart + 1; index < scan.length && depth > 0; index++) {
    const ch = scan[index];

    if (inComment) {
      if (ch === '\n' || ch === '\r') inComment = false;
      continue;
    }
    if (inTextBlock) {
      if (scan.startsWith('"""', index)) {
        inTextBlock = false;
        index += 2;
      }
      continue;
    }
    if (inString) {
      if (ch === '"' && !isEscaped(scan, index)) inString = false;
      continue;
    }
    if (ch === '#') {
      inComment = true;
      continue;
    }
    if (scan.startsWith('"""', index)) {
      inTextBlock = true;
      index += 2;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      depth++;
      continue;
    }
    if (ch === '}') {
      depth--;
      continue;
    }
    if (depth !== 1 || !scan.startsWith('syntax', index)) continue;

    const previous = scan[index - 1];
    const next = scan[index + 'syntax'.length];
    if (
      (previous !== undefined && /[\w-]/.test(previous)) ||
      (next !== undefined && /[\w-]/.test(next))
    ) {
      continue;
    }

    let valueStart = index + 'syntax'.length;
    while (/\s/.test(scan[valueStart] ?? '')) valueStart++;
    if (scan[valueStart] !== ':') continue;
    valueStart++;
    while (/\s/.test(scan[valueStart] ?? '')) valueStart++;
    if (scan[valueStart] !== '"') continue;

    const valueEnd = scan.indexOf('"', valueStart + 1);
    if (valueEnd === -1 || content.slice(valueStart + 1, valueEnd) !== currentVersion) {
      continue;
    }

    return content.slice(0, valueStart + 1) + targetVersion + content.slice(valueEnd);
  }

  return null;
}

/**
 * True when `after` reads its quotes with long fences and `before` does not, so
 * the same quotes would mean something else. Masking only changes a source that
 * is read with long fences.
 */
function startsReadingLongFences(before: string, after: string): boolean {
  return maskLongFences(before) === before && maskLongFences(after) !== after;
}

/**
 * Recursively discover all .prs files in a directory.
 */
export function discoverPrsFiles(
  dir: string,
  strict: boolean = false,
  includeSymbolicLinks: boolean = false
): string[] {
  const results: string[] = [];
  try {
    const entries = readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...discoverPrsFiles(fullPath, strict, includeSymbolicLinks));
      } else if (
        entry.name.endsWith('.prs') &&
        (entry.isFile() || (includeSymbolicLinks && entry.isSymbolicLink()))
      ) {
        results.push(fullPath);
      }
    }
  } catch (error) {
    const code = error instanceof Error ? (error as NodeJS.ErrnoException).code : undefined;
    if (strict && code !== 'ENOENT') throw error;
  }
  return results;
}

function loadValidationLockfile(config?: PromptScriptConfig): Lockfile | undefined {
  const lockfilePath = resolve('promptscript.lock');
  if (!existsSync(lockfilePath)) {
    return undefined;
  }
  const parsed: unknown = parseYaml(readFileSync(lockfilePath, 'utf-8'), { maxAliasCount: 100 });
  if (!isValidLockfile(parsed)) {
    throw new Error(`Invalid lockfile: ${lockfilePath}`);
  }
  return openLockfile(parsed, config);
}

/**
 * Validate PromptScript files without generating output.
 */
export async function validateCommand(options: ValidateOptions): Promise<void> {
  if (options.format !== undefined && options.format !== 'text' && options.format !== 'json') {
    ConsoleOutput.error(`Invalid output format: ${options.format}. Expected text or json.`);
    process.exitCode = 1;
    return;
  }

  if (options.fix && options.format === 'json') {
    ConsoleOutput.error('--fix cannot be combined with --format json');
    process.exitCode = 1;
    return;
  }

  if (options.fix) {
    await runFix(options.files);
    return;
  }

  const isJsonFormat = options.format === 'json';
  const spinner = isJsonFormat
    ? createSpinner('').stop()
    : createSpinner('Loading configuration...').start();
  const collected = collectResolverWarnings();

  try {
    const config = await loadEffectiveConfig();
    const lockfile = loadValidationLockfile(config);
    const vendorDir = resolve('.promptscript/vendor');

    // Resolve registry path (handles git registries)
    if (!isJsonFormat) spinner.text = 'Resolving registry...';
    const registry = await resolveRegistryPath(config, { vendorDir, lockfile });

    if (!isJsonFormat) spinner.text = 'Validating...';

    const root = process.cwd();
    const skills = await trackSkillSources(outputRoot(config, root), root);
    const compiler = new Compiler({
      resolver: projectResolverOptions(config, {
        projectRoot: root,
        registry,
        vendorDir,
        lockfile,
        skillHooks: skills.hooks,
      }),
      validator: {
        ...buildValidatorConfig(config),
        policies: options.skipPolicies ? undefined : config.policies,
        skipPolicies: options.skipPolicies,
      },
      models: config.models,
      ignoreHashes: options.ignoreHashes,
      formatters: [], // No formatters needed for validation only
      logger: collected.logger,
    });

    const entryPaths =
      options.files && options.files.length > 0
        ? options.files.map((file) => resolve(file))
        : [resolve(config.input?.entry ?? './.promptscript/project.prs')];

    for (const entryPath of entryPaths) {
      if (!existsSync(entryPath)) {
        handleEntryNotFound(entryPath, isJsonFormat, spinner);
        return;
      }
    }

    const results: ValidationResult[] = [];
    for (const entryPath of entryPaths) {
      results.push(await compiler.compile(entryPath));
    }
    const result: ValidationResult = {
      errors: results.flatMap((entry) => entry.errors),
      warnings: results.flatMap((entry) => entry.warnings),
    };

    const hasErrors = result.errors.length > 0;
    const hasWarnings = result.warnings.length > 0;
    const treatWarningsAsErrors = options.strict === true && hasWarnings;
    const failed = hasErrors || treatWarningsAsErrors;

    if (isJsonFormat) {
      outputJsonResult(toJsonOutput(result, !failed, collected.list()));
    } else {
      outputTextResult(result, failed, options.strict === true, collected.list(), spinner);
    }

    if (failed) {
      process.exitCode = 1;
    }
  } catch (error) {
    handleValidationError(
      error instanceof Error ? error : new Error(String(error)),
      isJsonFormat,
      collected.list(),
      spinner
    );
  }
}

function causeCodeOf(error: PSError): string | undefined {
  const cause = error.cause;
  return cause instanceof PSError && PS_CODE.test(cause.code) ? cause.code : undefined;
}

/**
 * Handle validation errors.
 */
function handleValidationError(
  error: Error,
  isJsonFormat: boolean,
  resolverWarnings: readonly string[],
  spinner: ReturnType<typeof createSpinner>
): void {
  if (isJsonFormat) {
    const cause = error instanceof PSError ? causeCodeOf(error) : undefined;
    const entry =
      error instanceof PSError && PS_CODE.test(error.code)
        ? {
            code: error.code,
            ...(cause ? { cause } : {}),
            message: error.message,
            location: toLocation(error.location),
          }
        : { message: error.message };
    outputJsonResult(createValidateReport(false, [entry], [], resolverWarnings));
  } else {
    spinner.fail('Error');
    ConsoleOutput.error(error.message);
    printResolverWarnings(resolverWarnings);
  }
  process.exitCode = 1;
}

/**
 * Output validation result as JSON.
 */
function outputJsonResult(result: ValidateReportV1): void {
  console.log(JSON.stringify(result, null, 2));
}

/** The files `prs validate` and the builds of the project start from, as absolute paths. */
function entryFiles(config: PromptScriptConfig | undefined): Set<string> {
  const entries = config ? getEffectiveEntryPaths(config) : [];
  entries.push(config?.input?.entry ?? './.promptscript/project.prs');
  return new Set(entries.map(realPath));
}

/** The file a path leads to through symlinks, or the absolute path when there is none. */
function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

/**
 * The resolvers to try on each file of `--fix`, in order. Only entry files read the
 * universal directory. When that fails, an entry is resolved without it.
 */
function fileResolvers(
  options: ResolverOptions,
  entries: ReadonlySet<string>
): (path: string) => Resolver[] {
  const entryResolver = new Resolver(options);
  const fileResolver = new Resolver({ ...options, skills: undefined });
  return (path) => (entries.has(realPath(path)) ? [entryResolver, fileResolver] : [fileResolver]);
}

/** The resolved program of a file, or the parsed one when no resolver gives one. */
async function resolveForFix(
  path: string,
  resolvers: Resolver[],
  parsed: Program,
  logger: Logger
): Promise<Program> {
  let ast = parsed;
  let failure: Error | undefined;
  for (const resolver of resolvers) {
    if (ast !== parsed) break;
    try {
      const resolved = await resolver.resolve(path);
      ast = resolved.ast ?? ast;
    } catch (error) {
      // Preserve direct fixes when unrelated imports cannot be resolved.
      failure ??= error as Error;
    }
  }
  // Only the entry has a second resolver, so a program after a failure lacks that directory
  if (failure !== undefined && ast !== parsed) {
    // Entries which share the broken file give the same warning, so it is printed once
    const file = failure instanceof PSError ? failure.location?.file : undefined;
    const where = file ? ` (${relative(process.cwd(), file)})` : '';
    logger.warn?.(`The universal directory was not read: ${failure.message}${where}`);
  }
  return ast;
}

function isSyntaxVersion(version: unknown): version is string {
  return typeof version === 'string' && isValidSemver(version);
}

function describeInvalidSyntax(version: unknown): string {
  return typeof version === 'string'
    ? `an invalid syntax version "${version}"`
    : 'a syntax version which is not a string';
}

/** The lowest syntax version which has all blocks and features of a program. */
function minimumSyntaxVersion(ast: Program): string {
  const minimums = [
    ...ast.blocks.map((block) => getMinimumVersionForBlock(block.name)),
    ...ast.extends.map((ext) => getMinimumVersionForBlock(ext.targetPath.split('.')[0]!)),
    ...getSyntaxFeatureUsages(ast).map((usage) => getMinimumVersionForFeature(usage.feature)),
  ];
  return minimums.reduce<string>(
    (highest, minimum) => (minimum && compareVersions(minimum, highest) > 0 ? minimum : highest),
    '1.0.0'
  );
}

/** Raise the syntax version of one file, and print what was done. */
async function fixFile(
  filePath: string,
  resolverFor: (path: string) => Resolver[],
  logger: Logger
): Promise<'fixed' | 'skipped' | 'unchanged'> {
  const content = readFileSync(filePath, 'utf-8');
  const { ast: parsed } = parse(content);
  const declaredVersion = parsed?.meta?.fields?.['syntax'];
  if (!parsed?.meta || declaredVersion === undefined) return 'unchanged';

  if (!isSyntaxVersion(declaredVersion)) {
    console.log(`Skipping: ${filePath} has ${describeInvalidSyntax(declaredVersion)}`);
    return 'skipped';
  }

  const path = resolve(filePath);
  const minRequired = minimumSyntaxVersion(
    await resolveForFix(path, resolverFor(path), parsed, logger)
  );
  const fixed = fixSyntaxVersion(content, declaredVersion, minRequired, parsed.meta.loc.offset);
  if (!fixed) return 'unchanged';

  if (startsReadingLongFences(content, fixed)) {
    ConsoleOutput.warning(
      `Skipped: ${filePath} syntax "${declaredVersion}" \u2192 "${minRequired}" would change ` +
        'how its quote fences are read. If you meant a long fence, declare syntax "1.7.0" by ' +
        'hand. Otherwise run `prs fmt` on the file, then fix it again.'
    );
    return 'skipped';
  }
  writeFileSync(filePath, fixed, 'utf-8');
  console.log(`Fixed: ${filePath} syntax "${declaredVersion}" \u2192 "${minRequired}"`);
  return 'fixed';
}

/**
 * Auto-fix syntax version issues in .prs files.
 */
async function runFix(requestedFiles?: string[]): Promise<void> {
  const files =
    requestedFiles && requestedFiles.length > 0
      ? requestedFiles.map((file) => resolve(file))
      : discoverPrsFiles('.promptscript');
  const configPath = findConfigFile();
  const config = configPath ? await loadEffectiveConfig(configPath) : undefined;
  const lockfile = loadValidationLockfile(config);
  const vendorDir = resolve('.promptscript/vendor');
  const registry = config
    ? await resolveRegistryPath(config, { vendorDir, lockfile })
    : { path: './registry' };
  const root = process.cwd();
  const skills = await trackSkillSources(outputRoot(config, root), root);
  const collected = collectResolverWarnings();
  const resolverOptions = {
    ...projectResolverOptions(config, {
      projectRoot: root,
      registry,
      vendorDir,
      lockfile,
      skillHooks: skills.hooks,
    }),
    logger: collected.logger,
    cache: false,
  };
  // The universal directory belongs to the entry files, of the project and of its build
  // profiles. Added to any other file, its blocks would raise the version that file needs.
  const resolverFor = fileResolvers(resolverOptions, entryFiles(config));

  const counts = { fixed: 0, skipped: 0, unchanged: 0 };
  for (const filePath of files) {
    counts[await fixFile(filePath, resolverFor, collected.logger)]++;
  }

  if (counts.fixed === 0 && counts.skipped === 0) {
    console.log('No syntax version fixes needed.');
  } else {
    if (counts.skipped > 0) console.log(`\n${counts.skipped} file(s) skipped.`);
    if (counts.fixed > 0) console.log(`\n${counts.fixed} file(s) fixed.`);
  }
  printResolverWarnings(collected.list());
}
