/** One version of a repository for all the statements which import from it. */
import { isSemverRange, redactRepoUrl, versionSatisfiesRange } from '@promptscript/resolver';

export interface VersionRequest {
  /** The version as written, `latest` when the statement names none */
  version: string;
  /** The registry file which asks, absent for the project itself */
  from?: string;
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

/** Equal for two sets of requests which lead to the same version. */
export function versionSignature(requests: VersionRequest[]): string {
  return [
    ...new Set(
      explicit(requests).map(
        (request) => `${request.from === undefined ? 'project' : 'file'} ${request.version}`
      )
    ),
  ]
    .sort()
    .join('\n');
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

  if (files.length === 0) {
    return meetsAll(await resolvePin(own.length > 0 ? own : ['latest']));
  }
  if (own.length === 0) {
    try {
      return { pin: await resolvePin(all), overridden: [] };
    } catch (error) {
      if (all.length === 1) throw error;
      const asked = files.map(({ version, from }) => `${from} asks for ${version}`);
      throw new Error(
        `No single version of ${redactRepoUrl(repoUrl)} fits all imports: ${asked.join(', ')}. ` +
          'Write the version to use in an @use of your project.',
        { cause: error }
      );
    }
  }
  if (all.every(isSemverRange)) {
    try {
      return meetsAll(await resolvePin(all));
    } catch {
      return meetsAll(await resolvePin(own));
    }
  }
  return meetsAll(await resolvePin(own));
}
