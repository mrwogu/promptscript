import { posix } from 'node:path';
import {
  policyAddress,
  PSError,
  trimSlashes,
  type Logger,
  type OriginRecord,
  type SourceLocation,
} from '@promptscript/core';

/**
 * An error with a place, when it has none yet. It is a copy with the same class, since all
 * imports of a file share the errors of its cached result.
 */
export function withPlace<E extends PSError>(error: E, location: SourceLocation): E {
  if (error.location) return error;
  const copy = new PSError(error.message, error.code);
  Object.setPrototypeOf(copy, Object.getPrototypeOf(error) as object);
  return Object.assign(copy as E, error, { location, stack: error.stack });
}

/** An error about the path of an import, which has no code, with the place of the import. */
export class ImportPathError extends Error {
  constructor(
    error: Error,
    readonly location: SourceLocation
  ) {
    super(error.message, { cause: error });
  }
}

/** The error of an import path with the place of its import. */
export function importPathError(error: unknown, location: SourceLocation): unknown {
  if (error instanceof PSError) return withPlace(error, location);
  return error instanceof Error ? new ImportPathError(error, location) : error;
}

/**
 * A place as a message shows it. A file of a repository has the name of its registry and its path
 * there, and not the folder of the copy or the address.
 */
export function shownPlace(location: SourceLocation, origins: OriginRecord): SourceLocation {
  const origin = origins.of(location.file);
  if (!origin || origin.kind === 'local' || !origin.repository) return location;
  if (origin.kind === 'registry') return { ...location, file: origin.path };

  const { addresses, path } = origin.repository;
  for (const [alias, entry] of Object.entries(origins.registries)) {
    const { url, root } = typeof entry === 'string' ? { url: entry } : entry;
    const folder = folderOf(root);
    if (addresses.includes(policyAddress(url)) && path.startsWith(folder)) {
      return { ...location, file: `${alias}/${path.slice(folder.length)}` };
    }
  }
  return { ...location, file: `${repositoryName(addresses[0])}/${path}` };
}

/**
 * The folder of an alias, with a slash at the end, as paths of the repository start with it.
 *
 * @param root - Is null for an empty `root:` in YAML
 */
function folderOf(root: string | null | undefined): string {
  if (!root) return '';
  const folder = trimSlashes(posix.normalize(root));
  return folder === '' || folder === '.' ? '' : `${folder}/`;
}

/** Owner and name of a repository, without its host. A local one has only a name. */
function repositoryName(address = ''): string {
  const isLocal = address.startsWith('file://');
  const names = address.replace(/^[a-z]+:\/\//, '').split('/');
  return (isLocal ? names.slice(-1) : names.slice(1)).join('/');
}

/** Warn about a place in a file. A logger which takes no places gets only the message. */
export function warnAt(logger: Logger, message: string, location: SourceLocation): void {
  if (logger.warnAt) logger.warnAt(message, location);
  else logger.warn(message);
}

/** The logger with the places as `shownPlace` gives them. */
export function withShownPlaces(logger: Logger, origins: () => OriginRecord): Logger {
  if (!logger.warnAt) return logger;
  return {
    verbose: (message) => logger.verbose(message),
    debug: (message) => logger.debug(message),
    warn: (message) => logger.warn(message),
    warnAt: (message, location) => logger.warnAt?.(message, shownPlace(location, origins())),
  };
}
