import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, lstatSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import type { PullOptions } from '../types.js';
import { loadEffectiveConfig } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import {
  createFileSystemRegistry,
  createHttpRegistry,
  createGitRegistry,
  GitCloneError,
  GitAuthError,
  GitRefNotFoundError,
  type Registry,
  redactRepoUrl,
} from '@promptscript/resolver';

/**
 * Pull updates from registry.
 * Supports local path, HTTP, and Git registries.
 */
export async function pullCommand(options: PullOptions): Promise<void> {
  const spinner = createSpinner('Loading configuration...').start();

  try {
    const selectedRefs = [options.branch, options.tag, options.commit].filter(Boolean);
    if (selectedRefs.length > 1) {
      spinner.fail('Git ref options are mutually exclusive');
      ConsoleOutput.error('Use only one of --branch, --tag, or --commit');
      process.exitCode = 1;
      return;
    }

    const config = await loadEffectiveConfig();

    // Check if inherit is configured
    if (!config.inherit) {
      spinner.warn('No inheritance configured');
      ConsoleOutput.muted('Add "inherit" to your config to pull from registry');
      return;
    }

    spinner.text = `Pulling ${config.inherit}...`;

    // Determine which registry to use and create it
    const registry = await createRegistry(config, options, spinner);

    // Parse inherit path (e.g., "@team/project" -> "team/project.prs")
    const inheritPath = parseInheritPath(config.inherit);
    const destinationRoot = resolve('./.promptscript/.inherited');
    const destPath = resolve(destinationRoot, inheritPath);
    const destinationRelativePath = relative(destinationRoot, destPath);
    if (
      destinationRelativePath.startsWith('..') ||
      resolve(destPath) === resolve(destinationRoot)
    ) {
      throw new Error(`Invalid inheritance path: ${config.inherit}`);
    }

    // Dry run mode does not fetch registry content or write files.
    if (options.dryRun) {
      spinner.succeed('Dry run completed');
      ConsoleOutput.newline();
      ConsoleOutput.dryRun(`Would fetch: ${config.inherit}`);
      ConsoleOutput.dryRun(`       to: ${destPath}`);
      if (existsSync(destPath)) {
        ConsoleOutput.dryRun('(would overwrite existing file)');
      }
      return;
    }

    // Check if file exists in registry
    spinner.text = `Checking ${inheritPath}...`;
    const exists = await registry.exists(inheritPath);

    if (!exists) {
      spinner.fail('Inheritance source not found');
      ConsoleOutput.error(`Not found in registry: ${config.inherit}`);
      ConsoleOutput.muted('Make sure the registry is configured correctly and the file exists');
      process.exitCode = 1;
      return;
    }

    // Check if destination exists and force flag
    if (existsSync(destPath) && !options.force) {
      spinner.warn('File already exists (use --force to overwrite)');
      ConsoleOutput.muted(destPath);
      return;
    }

    // Fetch the file content
    spinner.text = `Fetching ${inheritPath}...`;
    const content = await registry.fetch(inheritPath);

    // Create directory and write file
    assertNotBehindLink(destPath, destinationRoot);
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf-8');

    spinner.succeed('Pulled from registry');
    ConsoleOutput.success(destPath);
  } catch (error) {
    handlePullError(error, spinner);
    process.exitCode = 1;
  }
}

/**
 * Stop before a write which a link would take elsewhere. A link at or below the folder of
 * pulled files is never followed, also one without a target.
 */
function assertNotBehindLink(destPath: string, destinationRoot: string): void {
  const parent = dirname(destinationRoot);
  for (let path = destPath; path !== parent; path = dirname(path)) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink()) {
      throw new Error(`Cannot write through a link: ${path}`);
    }
  }
}

/**
 * Create the appropriate registry based on configuration and options.
 */
async function createRegistry(
  config: Awaited<ReturnType<typeof loadEffectiveConfig>>,
  options: PullOptions,
  spinner: ReturnType<typeof createSpinner>
): Promise<Registry> {
  // Determine Git ref (priority: CLI option > inherit version > config)
  const gitRef =
    options.commit ?? options.tag ?? options.branch ?? parseInheritVersion(config.inherit ?? '');

  // Priority 1: Git registry
  if (config.registry?.git) {
    const gitConfig = config.registry.git;
    spinner.text = `Connecting to Git registry: ${redactRepoUrl(gitConfig.url)}...`;

    return createGitRegistry({
      url: gitConfig.url,
      ref: gitRef ?? gitConfig.ref,
      path: gitConfig.path,
      auth: gitConfig.auth,
      timeout: gitConfig.timeout,
      fallbackUrl: gitConfig.fallbackUrl,
      cache: {
        enabled: !options.refresh && (config.registry.cache?.enabled ?? true),
        ttl: config.registry.cache?.ttl,
      },
    });
  }

  // Priority 2: HTTP registry
  if (config.registry?.url) {
    spinner.text = `Connecting to HTTP registry: ${redactRepoUrl(config.registry.url)}...`;

    const httpAuth = config.registry.auth;
    let token: string | undefined;

    if (httpAuth) {
      token =
        httpAuth.token ?? (httpAuth.tokenEnvVar ? process.env[httpAuth.tokenEnvVar] : undefined);
    }

    return createHttpRegistry({
      baseUrl: config.registry.url,
      auth: httpAuth && token ? { type: httpAuth.type, token } : undefined,
      cache: {
        enabled: config.registry.cache?.enabled ?? true,
        ttl: config.registry.cache?.ttl ?? 300000,
      },
    });
  }

  // Priority 3: Local filesystem registry
  const registryPath = config.registry?.path ?? './registry';
  spinner.text = `Using local registry: ${registryPath}...`;

  if (!existsSync(registryPath)) {
    throw new Error(`Local registry path not found: ${registryPath}`);
  }

  return createFileSystemRegistry(resolve(registryPath));
}

function parseInheritVersion(inheritPath: string): string | undefined {
  const versionIndex = inheritPath.lastIndexOf('@');
  const leadingAtIndex = inheritPath.indexOf('@');
  return versionIndex > leadingAtIndex
    ? inheritPath.slice(versionIndex + 1) || undefined
    : undefined;
}

/**
 * Parse an inherit path to a file path.
 * @example "@team/project" -> "team/project.prs"
 * @example "@org/team/base" -> "org/team/base.prs"
 * @example "@company/base@v1.0.0" -> "company/base.prs" (version handled by registry)
 */
function parseInheritPath(inheritPath: string): string {
  // Remove version suffix if present (e.g., @company/base@v1.0.0 -> @company/base)
  const versionIndex = inheritPath.lastIndexOf('@');
  const atIndex = inheritPath.indexOf('@');

  // If there are two @ symbols, the second one is the version
  let pathWithoutVersion = inheritPath;
  if (versionIndex > atIndex && versionIndex !== atIndex) {
    pathWithoutVersion = inheritPath.slice(0, versionIndex);
  }

  // Remove leading @
  let path = pathWithoutVersion.startsWith('@') ? pathWithoutVersion.slice(1) : pathWithoutVersion;
  const segments = path.split('/');
  if (
    segments.some((segment) => segment === '' || segment === '.' || segment === '..') ||
    path.includes('\\')
  ) {
    throw new Error(`Invalid inheritance path: ${inheritPath}`);
  }

  // Add .prs extension if not present
  if (!path.endsWith('.prs')) {
    path += '.prs';
  }

  return path;
}

/**
 * Handle pull errors with appropriate messages.
 */
function handlePullError(error: unknown, spinner: ReturnType<typeof createSpinner>): void {
  if (error instanceof GitAuthError) {
    spinner.fail('Git authentication failed');
    ConsoleOutput.error(error.message);
    ConsoleOutput.muted('Check your authentication configuration:');
    ConsoleOutput.muted('  - For token auth: ensure GITHUB_TOKEN or tokenEnvVar is set');
    ConsoleOutput.muted('  - For SSH auth: ensure SSH key is configured and accessible');
    return;
  }

  if (error instanceof GitRefNotFoundError) {
    spinner.fail('Git ref not found');
    ConsoleOutput.error(error.message);
    ConsoleOutput.muted('Available options:');
    ConsoleOutput.muted('  - Use --branch <name> to specify a branch');
    ConsoleOutput.muted('  - Use --tag <name> to specify a tag');
    ConsoleOutput.muted('  - Use --commit <hash> to specify a commit');
    return;
  }

  if (error instanceof GitCloneError) {
    spinner.fail('Git clone failed');
    ConsoleOutput.error(error.message);
    ConsoleOutput.muted('Possible causes:');
    ConsoleOutput.muted('  - Network connectivity issues');
    ConsoleOutput.muted('  - Invalid repository URL');
    ConsoleOutput.muted('  - Missing authentication for private repository');
    return;
  }

  // Generic error
  spinner.fail('Error');
  ConsoleOutput.error(error instanceof Error ? error.message : String(error));
}
