/** The real lockfile and URL functions, for the specs that mock the resolver package. */
export function lockExports(
  actual: typeof import('@promptscript/resolver')
): Partial<typeof import('@promptscript/resolver')> {
  return {
    GitRefNotFoundError: actual.GitRefNotFoundError,
    redactUrl: actual.redactUrl,
    hasUnsafePathParts: actual.hasUnsafePathParts,
    shownRefusedUrl: actual.shownRefusedUrl,
    redactRepoUrl: actual.redactRepoUrl,
    stripUrlCredentials: actual.stripUrlCredentials,
    repositoryKey: actual.repositoryKey,
    findLockedDependency: actual.findLockedDependency,
    lockRepositoryUrl: actual.lockRepositoryUrl,
    stripLockfileCredentials: actual.stripLockfileCredentials,
    hasLockfileCredentials: actual.hasLockfileCredentials,
    restoreLockfileCredentials: actual.restoreLockfileCredentials,
  };
}
