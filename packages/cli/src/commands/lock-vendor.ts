import type { Lockfile } from '@promptscript/core';
import {
  loadVendorManifest,
  lockRepositoryUrl,
  redactRepoUrl,
  repositoryAddress,
} from '@promptscript/resolver';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * The name of a repository in a comparison of the lockfile and the vendor manifest. Older
 * versions write `github.com/o/r` without a scheme.
 */
export function vendoredName(url: string): string {
  return repositoryAddress(lockRepositoryUrl(url));
}

/** The repositories of the lockfile which the vendor directory does not hold at their pin. */
export async function findStaleVendoredRepositories(lockfile: Lockfile): Promise<string[]> {
  const vendorDir = resolve('.promptscript/vendor');
  if (!existsSync(vendorDir)) return [];
  // A manifest which cannot be read fails a compile too
  const manifest = await loadVendorManifest(vendorDir).catch(() => null);
  const vendored = new Map(
    Object.entries(manifest?.dependencies ?? {}).map(([key, entry]) => [vendoredName(key), entry])
  );
  return Object.entries(lockfile.dependencies)
    .filter(([, dependency]) => dependency.source !== 'md' || dependency.skills !== undefined)
    .filter(([repoUrl, dependency]) => {
      const entry = vendored.get(vendoredName(repoUrl));
      return entry?.version !== dependency.version || entry?.commit !== dependency.commit;
    })
    .map(([repoUrl]) => redactRepoUrl(repoUrl));
}
