import { ResolveError, type RegistriesConfig, type SourceLocation } from '@promptscript/core';
import { redactRepoUrl } from './git-url-utils.js';
import { repositoryKey } from './lock-credentials.js';

/** The URLs of the registry aliases of a project, with their fallbacks. */
export function aliasUrls(registries: RegistriesConfig = {}): string[] {
  return Object.values(registries).flatMap((entry) => {
    if (typeof entry === 'string') return [entry];
    return entry.fallbackUrl ? [entry.url, entry.fallbackUrl] : [entry.url];
  });
}

/** Whether a repository is one of the URLs, compared as the lockfile compares them. */
export function isListedRepository(repoUrl: string, urls: Iterable<string>): boolean {
  const name = repositoryKey(repoUrl);
  return [...urls].some((url) => repositoryKey(url) === name);
}

/** The refusal of an import, with the config entry which allows it. */
export function unknownRepositoryError(
  repoUrl: string,
  importer: string,
  location: SourceLocation,
  registries: RegistriesConfig = {}
): ResolveError {
  const shown = redactRepoUrl(repoUrl);
  // Owner and name: a bare name such as `core` would take over `@core/...` of a registry
  const path = repositoryKey(shown).split('?')[0]!.split('/').slice(1);
  const words = path
    .slice(-2)
    .join('-')
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]+/g, '-');
  // Without the hyphens at both ends
  const name = /[a-z0-9](?:.*[a-z0-9])?/.exec(words)?.[0] ?? 'repository';
  let alias = `@${name}`;
  let copy = 2;
  while (alias in registries) {
    alias = `@${name}-${copy}`;
    copy++;
  }
  return new ResolveError(
    `${importer} imports ${shown}, a repository which the project does not know. ` +
      'A file of a registry or of another repository can import only repositories which the ' +
      'project knows. Files further down the chain can need their own entry, each run names one ' +
      'repository. To allow it, add under `registries` in promptscript.yaml:\n' +
      `  '${alias}': '${shown}'`,
    location
  );
}
