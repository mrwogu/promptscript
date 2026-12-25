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
}

const explicit = (requests: VersionRequest[]): VersionRequest[] =>
  requests.filter((request) => request.version !== 'latest');

const distinct = (requests: VersionRequest[]): string[] => [
  ...new Set(requests.map((request) => request.version)),
];

// Not by locale, so that every machine writes the same lockfile
function byCodeUnit(first: string, second: string): number {
  return first < second ? -1 : 1;
}

/** Equal for two sets of requests which lead to the same version. */
export function versionSignature(requests: VersionRequest[]): string {
  return [
    ...new Set(
      explicit(requests).map(
        (request) => `${request.from === undefined ? 'project' : 'file'} ${request.version}`
      )
    ),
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
    overridden: files.filter(
      ({ version }) =>
        version !== pin.version &&
        !(isSemverRange(version) && versionSatisfiesRange(pin.version, version))
    ),
  });

  const unfit = (requests: VersionRequest[], advice: string): Error =>
    new NoFittingVersionError(
      `No single version of ${redactRepoUrl(repoUrl)} fits all imports: ` +
        `${listed(requests)}. ${advice}`
    );
  const onlyNoMatch = (error: unknown): void => {
    if (!(error instanceof NoFittingVersionError)) throw error;
  };

  if (files.length === 0) return meetsAll(await projectPin(requests, resolvePin));
  if (own.length === 0) {
    try {
      return { pin: await resolvePin(all), overridden: [] };
    } catch (error) {
      onlyNoMatch(error);
      if (all.length === 1) {
        throw new NoFittingVersionError(
          `${(error as Error).message}. ${listed(files)}. ` +
            'Write the version to use in an @use of your project.'
        );
      }
      throw unfit(files, 'Write the version to use in an @use of your project.');
    }
  }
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
