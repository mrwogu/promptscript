import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, lstatSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { assertVersionPlace, portableRealpathSync, splitImportVersion } from '@promptscript/core';
import type { PullOptions } from '../types.js';
import { loadEffectiveConfig } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import { hasLogin, hideLoginAndFile } from '../utils/login-in-path.js';
import { linkLeavesProject } from '../utils/link-leaves-project.js';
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
  let hide = (message: string): string => message;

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

    // Before any message, because each of them names the path
    if (hasLogin(config.inherit)) {
      throw new Error(
        'Invalid inheritance path: `inherit` in promptscript.yaml has a login. ' +
          'Name a path in the registry, such as @team/base, and set the login under `registry`. ' +
          'If a branch or a tag stands after the @, remove it from the path and set it with ' +
          '--branch, --tag or `registry.git.ref`.'
      );
    }

    // A path with a version can still be an address with a login, such as a/token@host/o/r
    const { inherit } = config;
    hide = (message) => hideLoginAndFile(message, inherit);

    spinner.text = hide(`Pulling ${inherit}...`);

    // Determine which registry to use and create it
    const registry = await createRegistry(config, options, spinner, hide);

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
      ConsoleOutput.dryRun(`Would fetch: ${hide(inherit)}`);
      ConsoleOutput.dryRun(`       to: ${hide(destPath)}`);
      if (existsSync(destPath)) {
        ConsoleOutput.dryRun('(would overwrite existing file)');
      }
      return;
    }

    // Check if file exists in registry
    spinner.text = hide(`Checking ${inheritPath}...`);
    const exists = await registry.exists(inheritPath);

    if (!exists) {
      spinner.fail('Inheritance source not found');
      ConsoleOutput.error(`Not found in registry: ${hide(inherit)}`);
      ConsoleOutput.muted('Make sure the registry is configured correctly and the file exists');
      process.exitCode = 1;
      return;
    }

    // Check if destination exists and force flag
    if (existsSync(destPath) && !options.force) {
      spinner.warn('File already exists (use --force to overwrite)');
      ConsoleOutput.muted(hide(destPath));
      return;
    }

    // Fetch the file content
    spinner.text = hide(`Fetching ${inheritPath}...`);
    const content = await registry.fetch(inheritPath);

    // Create directory and write file
    assertNotBehindLink(destPath, destinationRoot);
    await mkdir(dirname(destPath), { recursive: true });
    await writeFile(destPath, content, 'utf-8');

    spinner.succeed('Pulled from registry');
    ConsoleOutput.success(hide(destPath));
  } catch (error) {
    handlePullError(error, spinner, hide);
    process.exitCode = 1;
  }
}

function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
}

/**
 * Stop before a write which a link would take elsewhere. A link below the folder of pulled
 * files is never followed, also one without a target. The folder which holds it may be a
 * link which stays in the project.
 */
function assertNotBehindLink(destPath: string, destinationRoot: string): void {
  const parent = dirname(destinationRoot);
  for (let path = destPath; path !== parent; path = dirname(path)) {
    if (isLink(path)) throw new Error(`Cannot write through a link: ${path}`);
  }
  if (isLink(parent) && (!existsSync(parent) || linkLeavesProject(parent, process.cwd()))) {
    throw new Error(`Cannot write through a link: ${parent}`);
  }
}

/**
 * Create the appropriate registry based on configuration and options.
 */
async function createRegistry(
  config: Awaited<ReturnType<typeof loadEffectiveConfig>>,
  options: PullOptions,
  spinner: ReturnType<typeof createSpinner>,
  hide: (message: string) => string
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
      auth:
        httpAuth && token
          ? {
              type: httpAuth.type,
              token,
              tokenSource: httpAuth.token === undefined ? httpAuth.tokenEnvVar : undefined,
            }
          : undefined,
      onWarning: (message) => ConsoleOutput.warning(hide(message)),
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

  // The folder is from the config of the user, so it may be a link to any place. Links
  // inside of it are checked against the folder which it really is.
  return createFileSystemRegistry(portableRealpathSync(resolve(registryPath)), process.cwd());
}

function parseInheritVersion(inheritPath: string): string | undefined {
  return splitImportVersion(inheritPath).version || undefined;
}

/**
 * Parse an inherit path to a file path.
 * @example "@team/project" -> "team/project.prs"
 * @example "@org/team/base" -> "org/team/base.prs"
 * @example "@company/base@v1.0.0" -> "company/base.prs" (version handled by registry)
 */
function parseInheritPath(inheritPath: string): string {
  // Remove version suffix if present (e.g., @company/base@v1.0.0 -> @company/base)
  assertVersionPlace(inheritPath);
  const pathWithoutVersion = splitImportVersion(inheritPath).path;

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
function handlePullError(
  error: unknown,
  spinner: ReturnType<typeof createSpinner>,
  hide: (message: string) => string
): void {
  if (error instanceof GitAuthError) {
    spinner.fail('Git authentication failed');
    ConsoleOutput.error(hide(error.message));
    ConsoleOutput.muted('Check your authentication configuration:');
    ConsoleOutput.muted('  - For token auth: ensure GITHUB_TOKEN or tokenEnvVar is set');
    ConsoleOutput.muted('  - For SSH auth: ensure SSH key is configured and accessible');
    return;
  }

  if (error instanceof GitRefNotFoundError) {
    spinner.fail('Git ref not found');
    ConsoleOutput.error(hide(error.message));
    ConsoleOutput.muted('Available options:');
    ConsoleOutput.muted('  - Use --branch <name> to specify a branch');
    ConsoleOutput.muted('  - Use --tag <name> to specify a tag');
    ConsoleOutput.muted('  - Use --commit <hash> to specify a commit');
    return;
  }

  if (error instanceof GitCloneError) {
    spinner.fail('Git clone failed');
    ConsoleOutput.error(hide(error.message));
    ConsoleOutput.muted('Possible causes:');
    ConsoleOutput.muted('  - Network connectivity issues');
    ConsoleOutput.muted('  - Invalid repository URL');
    ConsoleOutput.muted('  - Missing authentication for private repository');
    return;
  }

  // Generic error
  spinner.fail('Error');
  ConsoleOutput.error(hide(error instanceof Error ? error.message : String(error)));
}
