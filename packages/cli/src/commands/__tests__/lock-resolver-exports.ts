/** The real lockfile and URL functions, for the specs that mock the resolver package. */
export function lockExports(
  actual: typeof import('@promptscript/resolver')
): Partial<typeof import('@promptscript/resolver')> {
  return {
    redactUrl: actual.redactUrl,
    hasUnsafePathParts: actual.hasUnsafePathParts,
    redactRepoUrl: actual.redactRepoUrl,
    repositoryKey: actual.repositoryKey,
    findLockedDependency: actual.findLockedDependency,
    lockRepositoryUrl: actual.lockRepositoryUrl,
    stripLockfileCredentials: actual.stripLockfileCredentials,
    hasLockfileCredentials: actual.hasLockfileCredentials,
    restoreLockfileCredentials: actual.restoreLockfileCredentials,
  };
}
