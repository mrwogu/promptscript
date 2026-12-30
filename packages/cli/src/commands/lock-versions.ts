/** One version of a repository for all the statements which import from it. */
import { ResolveError } from '@promptscript/core';
import { isSemverRange, redactRepoUrl, versionSatisfiesRange } from '@promptscript/resolver';

/** No version of the repository meets all that is asked for. */
export class NoFittingVersionError extends ResolveError {}

export interface VersionRequest {
  /** The version as written, `latest` when the statement names none */
  version: string;
  /** The registry file which asks, absent for the project itself */
  from?: string;
  /** The file of the project which asks */
  at?: string;
}

export interface ChosenVersion<T> {
  pin: T;
  /** Requests of registry files which the pin does not meet */
  overridden: VersionRequest[];
  /** Registry files which decide the version of a repository the project imports itself */
  decidedBy: VersionRequest[];
}

const COMMIT_SHA = /^[0-9a-f]{40}$/i;

const explicit = (requests: VersionRequest[]): VersionRequest[] =>
  requests.filter((request) => request.version !== 'latest');

const distinct = (requests: VersionRequest[]): string[] => [
  ...new Set(requests.map((request) => request.version)),
];

// Not by locale, so that every machine writes the same lockfile
function byCodeUnit(first: string, second: string): number {
  return first < second ? -1 : 1;
}

// Only an @use of a project file has `at`, an alias which nothing imports has not
const projectImports = (requests: VersionRequest[]): boolean =>
  requests.some(({ at }) => at !== undefined);

// A registry file which names no version relies on the one of the project, as the project does
const isImported = (requests: VersionRequest[]): boolean =>
  projectImports(requests) ||
  requests.some(({ from, version }) => from !== undefined && version === 'latest');

/** Who imports without naming a version, for a message. */
export function plainImporters(requests: VersionRequest[]): string {
  if (projectImports(requests)) return 'your project';
  const files = requests.flatMap(({ from, version }) =>
    from !== undefined && version === 'latest' ? [from] : []
  );
  return [...new Set(files)].sort(byCodeUnit).join(', ');
}

/** How the project names a version itself, for a message. */
export function versionAdvice(requests: VersionRequest[], version: string): string {
  return projectImports(requests)
    ? `write ${version} in your @use`
    : `add an @use with ${version} to your project`;
}

/** Equal for two sets of requests which lead to the same version. */
export function versionSignature(requests: VersionRequest[]): string {
  // The walk can see the project import after the version which a registry file asks for
  const marksImport = isImported(requests) && explicit(requests).some(({ from }) => from);
  return [
    ...new Set([
      ...(marksImport ? ['imported'] : []),
      ...explicit(requests).map(
        (request) => `${request.from === undefined ? 'project' : 'file'} ${request.version}`
      ),
    ]),
  ]
    .sort(byCodeUnit)
    .join('\n');
}

const listed = (requests: VersionRequest[]): string =>
  requests
    .map(({ version, from, at }) => `${from ?? at ?? 'your project'} asks for ${version}`)
    .join(', ');

/** The pin when only the project asks for versions. */
async function projectPin<T>(
  requests: VersionRequest[],
  resolvePin: (versions: string[]) => Promise<T>
): Promise<T> {
  const asked = explicit(requests);
  const own = distinct(asked);
  try {
    return await resolvePin(own.length > 0 ? own : ['latest']);
  } catch (error) {
    if (!(error instanceof NoFittingVersionError) || own.length === 1) throw error;
    throw new NoFittingVersionError(
      `${error.message}. ${listed(asked)}. Write one version in your project.`
    );
  }
}

function onlyNoMatch(error: unknown): void {
  if (!(error instanceof NoFittingVersionError)) throw error;
}

/** The pin when only registry files ask for versions. */
async function filesPin<T>(
  repoUrl: string,
  requests: VersionRequest[],
  resolvePin: (versions: string[]) => Promise<T>
): Promise<ChosenVersion<T>> {
  const files = explicit(requests);
  const all = distinct(files);
  const imported = isImported(requests);
  const commit = imported ? files.find(({ version }) => COMMIT_SHA.test(version)) : undefined;
  if (commit) {
    const advice = versionAdvice(requests, `@${commit.version} or another version`);
    // A commit can be outside of every branch and tag, so the project has to name it
    throw new NoFittingVersionError(
      `${commit.from} asks for commit ${commit.version} of ${redactRepoUrl(repoUrl)}, ` +
        `imported without a version by ${plainImporters(requests)}. A commit from a registry ` +
        `file is not used then. To use it, ${advice}.`
    );
  }
  try {
    const pin = await resolvePin(all);
    return { pin, overridden: [], decidedBy: imported ? files : [] };
  } catch (error) {
    onlyNoMatch(error);
    if (all.length === 1) throw error;
    const advice = versionAdvice(requests, 'the version to use');
    throw new NoFittingVersionError(
      `No single version of ${redactRepoUrl(repoUrl)} fits all imports: ` +
        `${listed(files)}. ${advice.charAt(0).toUpperCase()}${advice.slice(1)}.`
    );
  }
}

/**
 * Pick the version of a repository. Ranges are combined. A version which the project
 * writes wins over the ones of registry files.
 */
export async function chooseVersion<T extends { version: string }>(
  repoUrl: string,
  requests: VersionRequest[],
  resolvePin: (versions: string[]) => Promise<T>
): Promise<ChosenVersion<T>> {
  const own = distinct(explicit(requests).filter((request) => request.from === undefined));
  const files = explicit(requests).filter((request) => request.from !== undefined);
  const all = distinct(explicit(requests));
  const meetsAll = (pin: T): ChosenVersion<T> => ({
    pin,
    decidedBy: [],
    overridden: files.filter(
      ({ version }) =>
        version !== pin.version &&
        !(isSemverRange(version) && versionSatisfiesRange(pin.version, version))
    ),
  });

  if (files.length === 0) return meetsAll(await projectPin(requests, resolvePin));
  if (own.length === 0) return filesPin(repoUrl, requests, resolvePin);
  if (all.every(isSemverRange)) {
    try {
      return meetsAll(await resolvePin(all));
    } catch (error) {
      onlyNoMatch(error);
      return meetsAll(await resolvePin(own));
    }
  }
  return meetsAll(await resolvePin(own));
}
