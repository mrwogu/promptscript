import { posix, win32 } from 'node:path';

/** Variables besides `GIT_*` that make simple-git refuse to run Git. */
const GUARDED_NAMES: ReadonlySet<string> = new Set([
  'EDITOR',
  'VISUAL',
  'PAGER',
  'PREFIX',
  'SSH_ASKPASS',
]);

/**
 * Guarded variables of the user that registry Git keeps. They describe how to
 * reach and trust a server or which config files to read. Listed one by one, so
 * that `GIT_SSL_NO_VERIFY` and every variable added later stay dropped.
 */
const KEPT_NAMES: ReadonlySet<string> = new Set([
  'SSH_ASKPASS',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'GIT_SSH_VARIANT',
  'GIT_SSL_CAINFO',
  'GIT_SSL_CAPATH',
  'GIT_SSL_CERT',
  'GIT_SSL_KEY',
  'GIT_CONFIG_GLOBAL',
  'GIT_CONFIG_SYSTEM',
  'GIT_CONFIG_NOSYSTEM',
]);

/** Settings every registry Git process runs with. */
const FIXED_ENVIRONMENT: Readonly<Record<string, string>> = {
  GIT_TERMINAL_PROMPT: '0',
  GCM_INTERACTIVE: 'never',
  // With SSH_ASKPASS or `core.askPass` visible, Git would open a GUI prompt for
  // HTTPS credentials despite GIT_TERMINAL_PROMPT. An empty value stops both.
  GIT_ASKPASS: '',
  // A global `git lfs install` would smudge files, which then no longer match
  // the blob hashes of the commit.
  GIT_LFS_SKIP_SMUDGE: '1',
  // Errors are recognized by their English text.
  LC_ALL: 'C',
  LANGUAGE: '',
};

function isGuarded(name: string): boolean {
  return name.startsWith('GIT_') || GUARDED_NAMES.has(name);
}

/**
 * Whether a Windows path names its drive or UNC share. `\tools` counts as absolute
 * for Node, but depends on the current drive.
 */
export function isFullyQualifiedWindowsPath(path: string): boolean {
  return /^(?:[a-z]:[\\/]|[\\/]{2}[^\\/]+[\\/]+[^\\/])/i.test(path);
}

/**
 * PATH without relative or empty entries. Git runs inside the checkout, where
 * such an entry would find programs committed to the registry. Quotes and outer
 * spaces are removed on Windows only: elsewhere they are part of the name.
 */
function absolutePathEntries(pathValue: string): string {
  const windows = process.platform === 'win32';
  const { delimiter } = windows ? win32 : posix;
  return pathValue
    .split(delimiter)
    .map((entry) => (windows ? entry.replaceAll('"', '').trim() : entry))
    .filter(windows ? isFullyQualifiedWindowsPath : posix.isAbsolute)
    .join(delimiter);
}

/**
 * An environment whose PATH has no relative or empty entries, for a program that runs in a
 * checkout. Without any absolute entry PATH is left out, and the system default applies: an
 * empty PATH would search the checkout.
 *
 * @param environment - The environment to copy
 */
export function absolutePathEnvironment(
  environment: Readonly<NodeJS.ProcessEnv> = process.env
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(environment)) {
    // Windows names the variable `Path`
    if (name.toUpperCase() !== 'PATH') {
      env[name] = value;
      continue;
    }
    const path = absolutePathEntries(value ?? '');
    if (path !== '') env[name] = path;
  }
  return env;
}

/**
 * The name a variable of the user is passed on as, or `undefined` to drop it.
 * Windows names are case-insensitive, elsewhere only the exact name is read by
 * Git. The simple-git guard ignores case on every platform.
 */
function passedName(name: string): string | undefined {
  const upperName = name.trim().toUpperCase();
  const exactName = process.platform === 'win32' ? upperName : name;
  if (Object.hasOwn(FIXED_ENVIRONMENT, exactName)) return undefined;
  if (!isGuarded(upperName)) return name;
  return KEPT_NAMES.has(exactName) ? exactName : undefined;
}

/**
 * The environment of registry Git: the user's own, so that SSH, proxies, CA
 * files and the global config work, without the guarded variables that are not
 * in the kept list. `GIT_DIR`, `GIT_WORK_TREE` and `GIT_INDEX_FILE`, set in every
 * Git hook, would point a checkout or reset at the user's repository instead of
 * the registry clone. Never allow all `GIT_*`.
 *
 * @param overrides - Variables that win over the user's and the fixed ones
 * @returns The environment, and the guarded names simple-git must allow
 */
export function buildGitEnvironment(overrides: Readonly<Record<string, string>>): {
  env: Record<string, string>;
  allowEnvironment: string[];
} {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(absolutePathEnvironment())) {
    const passed = passedName(name);
    if (value !== undefined && passed !== undefined) env[passed] = value;
  }
  Object.assign(env, FIXED_ENVIRONMENT, overrides);
  const allowEnvironment = Object.keys(env)
    .filter((name) => isGuarded(name.toUpperCase()))
    .sort((left, right) => left.localeCompare(right));
  return { env, allowEnvironment };
}
