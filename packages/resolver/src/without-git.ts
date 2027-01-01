/**
 * The mark of the options of a resolver for an editor. Such a resolver starts no Git, changes no
 * file and waits for no other command. It reads only a copy of a registry which is on the disk.
 * Without Git the files cannot be compared with the locked commit, so the result lists their
 * repositories as `unverified`. Never write such a result to the disk.
 *
 * Nothing outside of this file has the key, so no config file, argument or environment variable
 * can set it. `createEditorResolver` is the only way.
 */
const WITHOUT_GIT: unique symbol = Symbol('promptscript.withoutGit');

/** The options with the mark. A copy of them has it too. */
export function withoutGit<T extends object>(options: T): T {
  return { ...options, [WITHOUT_GIT]: true };
}

/**
 * Whether options have the mark. A wrong value of it is an error, since without the mark the
 * resolver starts Git.
 */
export function isWithoutGit(options: object): boolean {
  const value = (options as { readonly [WITHOUT_GIT]?: unknown })[WITHOUT_GIT];
  if (value === undefined || value === true) return value === true;
  throw new TypeError('Only `createEditorResolver` may set the option for an editor.');
}

/**
 * Stop a caller which makes files out of a result.
 *
 * @throws TypeError for the options of `createEditorResolver`
 * @internal Used by the compiler.
 */
export function assertVerifiedResolution(options: object): void {
  if (isWithoutGit(options)) {
    throw new TypeError(
      'The files of an editor resolver are not verified, so nothing may be compiled from them.'
    );
  }
}
