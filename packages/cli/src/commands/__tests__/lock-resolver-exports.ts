/** The real lockfile and URL functions, for the specs that mock the resolver package. */
export function lockExports(
  actual: typeof import('@promptscript/resolver')
): Partial<typeof import('@promptscript/resolver')> {
  return {
    // It reads the disk, which these specs mock
    assertWriteStaysInProject: () => undefined,
    redactUrl: actual.redactUrl,
    redactAbout: actual.redactAbout,
    repositoryAddress: actual.repositoryAddress,
    assertRepositoryAddress: actual.assertRepositoryAddress,
    isHiddenUrl: actual.isHiddenUrl,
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
