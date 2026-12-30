import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { parseYaml } from '../utils/yaml.js';
import type { VendorSyncOptions, VendorCheckOptions } from '../types.js';
import { loadEffectiveConfig } from '../config/loader.js';
import { createSpinner, ConsoleOutput } from '../output/console.js';
import type { Lockfile, LockfileDependency } from '@promptscript/core';
import { isValidLockfile } from '@promptscript/core';
import {
  getVendorRepositoryRelativePath,
  GitRegistry,
  hashVendorRepository,
  isInsideCachePath,
  loadVendorManifest,
  repositoryKey,
  assertRepositoryAddress,
  resolveVendoredRepository,
  VENDOR_GIT_DIR,
  VENDOR_MANIFEST_FILE,
  verifyVendoredGitRepository,
  type VendorManifest,
  type VendorManifestEntry,
  redactRepoUrl,
  lockRepositoryUrl,
} from '@promptscript/resolver';
import { LOCKFILE_PATH } from './lock.js';
import { vendoredName } from './lock-vendor.js';
import { openLockfile } from '../utils/lock-credentials.js';

/** Local vendor directory where dependencies are copied. */
const VENDOR_DIR = '.promptscript/vendor';

/** The files are compared with their commit, so no rule of the project may change them. */
const ATTRIBUTES = '* -text -ident -filter -working-tree-encoding\n';

/**
 * Write a ref to the vendored commit. Without any the folder `refs` is empty, Git does not commit
 * it to the project, and a clone of the project has no valid repository.
 */
async function keepRefsFolder(gitDir: string, commit: string): Promise<void> {
  const folder = join(gitDir, 'refs', 'prs');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'vendored'), `${commit}\n`, 'utf-8');
}

/**
 * Clone all locked dependencies into .promptscript/vendor/.
 *
 * Reads promptscript.lock to determine which repositories and commits are
 * pinned, then creates a self-contained tree for offline and CI builds.
 */
export async function vendorSyncCommand(options: VendorSyncOptions): Promise<void> {
  const spinner = createSpinner('Syncing vendor directory...').start();

  try {
    const storedLockfile = await loadLockfile();
    if (!storedLockfile) {
      spinner.fail('No lockfile found');
      ConsoleOutput.muted('Run: prs lock');
      process.exitCode = 1;
      return;
    }

    const config = await loadEffectiveConfig();
    const deps = getRepositoryDependencies(openLockfile(storedLockfile, config));
    const defaultGitRegistry = config.registry?.git;
    validateDependencyPaths(deps);

    if (options.dryRun) {
      spinner.succeed(`Dry run completed (${deps.length} dependencies ready)`);
      return;
    }

    const vendorDir = resolve(VENDOR_DIR);
    await validateVendorParentDirectory(vendorDir, true);
    const recoveredBackup = await recoverVendorDirectory(vendorDir);
    if (recoveredBackup) {
      ConsoleOutput.warn(`Recovered interrupted vendor update: ${recoveredBackup}`);
    }
    const stagingDir = await mkdtemp(join(dirname(vendorDir), '.vendor-stage-'));
    try {
      const manifest: VendorManifest = { version: 1, dependencies: {} };
      const clonedPaths = new Map<string, string>();

      for (const [repoUrl, dependency] of deps) {
        const vendorPath = getVendorRepositoryRelativePath(repoUrl);
        let integrity = clonedPaths.get(vendorPath);
        if (!integrity) {
          const matchesRepository = (candidate: string): boolean =>
            repositoryKey(candidate) === repositoryKey(repoUrl);
          const defaultRegistryMatches =
            defaultGitRegistry !== undefined &&
            [defaultGitRegistry.url, defaultGitRegistry.fallbackUrl]
              .filter((candidate): candidate is string => candidate !== undefined)
              .some(matchesRepository);
          const aliasRegistry = Object.values(config.registries ?? {})
            .map((entry) => (typeof entry === 'string' ? { url: entry } : entry))
            .find((entry) => matchesRepository(entry.url));
          const configuredRegistry = defaultRegistryMatches ? defaultGitRegistry : aliasRegistry;
          const cloneUrl = toCloneUrl(configuredRegistry?.url ?? repoUrl);
          const configuredFallback = configuredRegistry?.fallbackUrl ?? dependency.gitUrl;
          const fallbackUrl =
            configuredFallback && toCloneUrl(configuredFallback) !== cloneUrl
              ? toCloneUrl(configuredFallback)
              : dependency.gitUrl && cloneUrl !== toCloneUrl(repoUrl)
                ? toCloneUrl(repoUrl)
                : undefined;
          const registryAuth = defaultRegistryMatches ? defaultGitRegistry.auth : undefined;
          const targetDir = join(stagingDir, vendorPath);
          const tag =
            dependency.version !== 'latest' && !/^[0-9a-f]{40}$/i.test(dependency.version)
              ? dependency.version
              : undefined;
          const registry = new GitRegistry({ url: cloneUrl, auth: registryAuth });
          await registry.cloneAtTag(cloneUrl, tag, targetDir, fallbackUrl);
          await registry.checkoutCommit(targetDir, dependency.commit);
          await registry.removeRemote(targetDir);
          await rename(join(targetDir, '.git'), join(targetDir, VENDOR_GIT_DIR));
          await keepRefsFolder(join(targetDir, VENDOR_GIT_DIR), dependency.commit);
          await verifyVendoredGitRepository(targetDir, dependency.commit);
          integrity = await hashVendorRepository(targetDir);
          clonedPaths.set(vendorPath, integrity);
        }
        manifest.dependencies[lockRepositoryUrl(repoUrl)] = {
          commit: dependency.commit,
          integrity,
          path: vendorPath,
          version: dependency.version,
        };
      }

      await writeFile(
        join(stagingDir, VENDOR_MANIFEST_FILE),
        `${JSON.stringify(manifest, null, 2)}\n`,
        'utf-8'
      );
      await writeFile(join(stagingDir, '.gitattributes'), ATTRIBUTES, 'utf-8');
      const retainedBackup = await replaceVendorDirectory(stagingDir, vendorDir);
      if (retainedBackup) {
        ConsoleOutput.warn(`Old vendor backup could not be removed: ${retainedBackup}`);
      }
    } catch (error) {
      await rm(stagingDir, { recursive: true, force: true });
      throw error;
    }

    spinner.succeed(`Vendor synced (${deps.length} dependencies downloaded)`);
  } catch (error) {
    spinner.fail('Vendor sync failed');
    ConsoleOutput.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

/**
 * Verify that the vendor directory matches the lockfile.
 */
export async function vendorCheckCommand(_options: VendorCheckOptions): Promise<void> {
  const spinner = createSpinner('Checking vendor directory...').start();

  try {
    const storedLockfile = await loadLockfile();
    if (!storedLockfile) {
      spinner.fail('No lockfile found');
      ConsoleOutput.muted('Run: prs lock');
      process.exitCode = 1;
      return;
    }

    const deps = getRepositoryDependencies(openLockfile(storedLockfile));
    validateDependencyPaths(deps);
    const vendorDir = resolve(VENDOR_DIR);
    await validateVendorParentDirectory(vendorDir, false);
    const recoveredBackup = await recoverVendorDirectory(vendorDir);
    if (recoveredBackup) {
      ConsoleOutput.warn(`Recovered interrupted vendor update: ${recoveredBackup}`);
    }
    if (deps.length === 0 && !existsSync(vendorDir)) {
      spinner.succeed('Vendor directory matches lockfile');
      return;
    }
    if (!existsSync(vendorDir)) {
      spinner.fail('Vendor directory does not exist');
      ConsoleOutput.muted('Run: prs vendor sync');
      process.exitCode = 1;
      return;
    }

    const manifest = await loadVendorManifest(vendorDir);
    if (!manifest) {
      throw new Error(`Vendor manifest is missing: ${VENDOR_MANIFEST_FILE}`);
    }
    const issues: Array<{ repoUrl: string; issue: string }> = [];
    const expectedKeys = new Set(deps.map(([repoUrl]) => vendoredName(repoUrl)));
    const entries = readVendorEntries(manifest);

    for (const [repoUrl, dep] of deps) {
      const manifestEntry = entries.get(vendoredName(repoUrl));
      if (!manifestEntry) {
        issues.push({ repoUrl, issue: 'missing from vendor manifest' });
        continue;
      }
      if (manifestEntry.version !== dep.version) {
        issues.push({ repoUrl, issue: 'version does not match lockfile' });
        continue;
      }
      if (manifestEntry.commit !== dep.commit) {
        issues.push({ repoUrl, issue: 'commit does not match lockfile' });
        continue;
      }
      try {
        await resolveVendoredRepository(vendorDir, repoUrl, dep.version, dep.commit);
      } catch (error) {
        issues.push({
          repoUrl,
          issue: error instanceof Error ? error.message : String(error),
        });
      }
    }

    for (const repoUrl of entries.keys()) {
      if (!expectedKeys.has(repoUrl)) {
        issues.push({ repoUrl, issue: 'not present in lockfile' });
      }
    }

    if (issues.length === 0) {
      spinner.succeed('Vendor directory matches lockfile');
    } else {
      spinner.fail(`Vendor directory out of sync (${issues.length} issue(s))`);
      ConsoleOutput.newline();
      for (const { repoUrl, issue } of issues) {
        ConsoleOutput.error(`${redactRepoUrl(repoUrl)}: ${issue}`);
      }
      ConsoleOutput.newline();
      ConsoleOutput.muted('Run: prs vendor sync');
      process.exitCode = 1;
    }
  } catch (error) {
    spinner.fail('Vendor check failed');
    ConsoleOutput.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

/** The manifest entries by the URL without credentials, with a warning for an old manifest. */
function readVendorEntries(manifest: VendorManifest): Map<string, VendorManifestEntry> {
  let holdsCredentials = false;
  const entries = new Map(
    Object.entries(manifest.dependencies).map(([key, entry]) => {
      holdsCredentials ||= lockRepositoryUrl(key) !== key;
      return [vendoredName(key), entry] as const;
    })
  );
  if (holdsCredentials) {
    console.warn(
      'Warning: the vendor manifest holds a user name, password or token in a repository URL. ' +
        '`prs vendor sync` removes it. If it is a password or token, change it, ' +
        'because it can be in your Git history.'
    );
  }
  return entries;
}

/** Load and validate the project lockfile. */
async function loadLockfile(): Promise<Lockfile | null> {
  if (!existsSync(LOCKFILE_PATH)) {
    return null;
  }

  try {
    const content = await readFile(LOCKFILE_PATH, 'utf-8');
    const parsed: unknown = parseYaml(content, { maxAliasCount: 100 });
    if (!isValidLockfile(parsed)) {
      throw new Error(`Invalid lockfile: ${LOCKFILE_PATH}`);
    }
    return parsed;
  } catch (error) {
    throw new Error(`Unable to read lockfile: ${LOCKFILE_PATH}`, { cause: error });
  }
}

function getRepositoryDependencies(lockfile: Lockfile): Array<[string, LockfileDependency]> {
  return Object.entries(lockfile.dependencies).filter(
    ([, dependency]) => dependency.source !== 'md' || dependency.skills !== undefined
  );
}

function validateDependencyPaths(dependencies: Array<[string, LockfileDependency]>): void {
  const paths = new Map<string, { commit: string; path: string }>();
  for (const [repoUrl, dependency] of dependencies) {
    if (!/^[0-9a-f]{40}$/i.test(dependency.commit) || /^0{40}$/.test(dependency.commit)) {
      throw new Error(`Dependency is not pinned to an exact commit: ${redactRepoUrl(repoUrl)}`);
    }
    const vendorPath = getVendorRepositoryRelativePath(repoUrl);
    const portablePath = vendorPath.toLowerCase();
    const existing = paths.get(portablePath);
    if (existing && existing.path !== vendorPath) {
      throw new Error(`Lockfile entries collide at vendor path ${vendorPath}`);
    }
    if (existing && existing.commit !== dependency.commit) {
      throw new Error(`Conflicting lockfile entries map to ${vendorPath}`);
    }
    paths.set(portablePath, { commit: dependency.commit, path: vendorPath });
  }
}

function toCloneUrl(repoUrl: string): string {
  // Checked as written: a scheme added to the value would hide what it starts with
  assertRepositoryAddress(repoUrl);
  return /^[a-z][a-z\d+.-]*:\/\//i.test(repoUrl) || repoUrl.startsWith('git@')
    ? repoUrl
    : `https://${repoUrl}`;
}

async function validateVendorParentDirectory(
  vendorDir: string,
  createIfMissing: boolean
): Promise<void> {
  const projectRoot = await realpath('.');
  const parentDir = dirname(vendorDir);
  if (createIfMissing) {
    await mkdir(parentDir, { recursive: true });
  }
  try {
    const [metadata, parentRealPath] = await Promise.all([lstat(parentDir), realpath(parentDir)]);
    if (
      metadata.isSymbolicLink() ||
      !metadata.isDirectory() ||
      parentRealPath === projectRoot ||
      !isInsideCachePath(parentRealPath, projectRoot)
    ) {
      throw new Error(`Unsafe vendor parent directory: ${parentDir}`);
    }
  } catch (error) {
    if (
      !createIfMissing &&
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT'
    ) {
      return;
    }
    throw error;
  }
}

async function replaceVendorDirectory(
  stagingDir: string,
  vendorDir: string
): Promise<string | null> {
  if (!existsSync(vendorDir)) {
    await rename(stagingDir, vendorDir);
    return null;
  }

  const backupDir = `${vendorDir}.backup-${process.pid}-${Date.now()}`;
  await rename(vendorDir, backupDir);
  try {
    await rename(stagingDir, vendorDir);
  } catch (error) {
    if (!existsSync(vendorDir)) {
      await rename(backupDir, vendorDir);
    }
    throw error;
  }
  try {
    await rm(backupDir, { recursive: true, force: true });
    return null;
  } catch {
    return backupDir;
  }
}

async function recoverVendorDirectory(vendorDir: string): Promise<string | null> {
  if (existsSync(vendorDir)) {
    return null;
  }
  const parentDir = dirname(vendorDir);
  const prefix = `${basename(vendorDir)}.backup-`;
  let backups;
  try {
    backups = (await readdir(parentDir, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .sort((left, right) => {
        const leftTime = Number(left.name.slice(left.name.lastIndexOf('-') + 1));
        const rightTime = Number(right.name.slice(right.name.lastIndexOf('-') + 1));
        return rightTime - leftTime;
      });
  } catch {
    return null;
  }
  const backup = backups[0];
  if (!backup) {
    return null;
  }
  const backupPath = join(parentDir, backup.name);
  await rename(backupPath, vendorDir);
  return backupPath;
}
