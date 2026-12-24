/** The real lockfile and URL functions, for the specs that mock the resolver package. */
export function lockExports(
  actual: typeof import('@promptscript/resolver')
): Partial<typeof import('@promptscript/resolver')> {
  return {
    redactUrl: actual.redactUrl,
    // These specs take a repository name as it is written; the address rule has specs of its own
    repositoryAddress: (url: string) => url,
    GitRefNotFoundError: actual.GitRefNotFoundError,
    hasUnsafePathParts: actual.hasUnsafePathParts,
    shownRefusedUrl: actual.shownRefusedUrl,
    redactRepoUrl: actual.redactRepoUrl,
    repositoryKey: actual.repositoryKey,
    findLockedDependency: actual.findLockedDependency,
    lockRepositoryUrl: actual.lockRepositoryUrl,
    stripLockfileCredentials: actual.stripLockfileCredentials,
    hasLockfileCredentials: actual.hasLockfileCredentials,
    restoreLockfileCredentials: actual.restoreLockfileCredentials,
  };
}
