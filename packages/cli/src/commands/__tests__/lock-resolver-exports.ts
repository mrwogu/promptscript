/** The real lockfile and URL functions, for the specs that mock the resolver package. */
export function lockExports(
  actual: typeof import('@promptscript/resolver')
): Partial<typeof import('@promptscript/resolver')> {
  return {
    redactUrl: actual.redactUrl,
    repositoryAddress: actual.repositoryAddress,
    assertRepositoryAddress: actual.assertRepositoryAddress,
    isHiddenUrl: actual.isHiddenUrl,
    stripUrlCredentials: actual.stripUrlCredentials,
    GitRefNotFoundError: actual.GitRefNotFoundError,
    hasUnsafePathParts: actual.hasUnsafePathParts,
    shownRefusedUrl: actual.shownRefusedUrl,
    redactRepoUrl: actual.redactRepoUrl,
    repositoryKey: actual.repositoryKey,
    findLockedDependency: actual.findLockedDependency,
    lockRepositoryUrl: actual.lockRepositoryUrl,
    formerLockName: actual.formerLockName,
    stripLockfileCredentials: actual.stripLockfileCredentials,
    hasLockfileCredentials: actual.hasLockfileCredentials,
    restoreLockfileCredentials: actual.restoreLockfileCredentials,
  };
}
