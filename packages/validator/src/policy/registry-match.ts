import {
  anyTransport,
  OriginRecord,
  POLICY_SCOPE,
  policyAddress,
  trimSlashes,
  type FileOrigin,
  type PolicyDefinition,
  type PolicyScope,
  type RegistriesConfig,
  type RegistryAliasEntry,
  type ScopedPolicy,
} from '@promptscript/core';

/**
 * How many of the addresses a file may come from a name has to cover: `every` to accept a
 * file, `some` to find what a policy protects.
 */
export type AddressMatch = 'every' | 'some';

/** What one policy knows about files: the record, and the registries its names stand for. */
export interface PolicyOrigins {
  of(file: string): FileOrigin | undefined;
  scope: MatchScope;
}

/** A scope, with whether the project reads another registry than the declaring config sets. */
export interface MatchScope extends PolicyScope {
  registryRepointed?: boolean;
  /** Aliases of the effective config, which may redefine the declared ones */
  projectRegistries?: RegistriesConfig;
}

/** The record for a program which was not read by a resolver: virtual registry paths. */
export function virtualOrigins(): OriginRecord {
  return new OriginRecord({ registryDirectory: '' });
}

export function policyOrigins(policy: PolicyDefinition, record: OriginRecord): PolicyOrigins {
  const scope = (policy as ScopedPolicy)[POLICY_SCOPE] ?? { registries: record.registries };
  const registryRepointed = scope.registry !== undefined && !record.reads(scope.registry);
  return {
    of: (file) => record.of(file),
    scope: { ...scope, registryRepointed, projectRegistries: record.registries },
  };
}

interface AliasPlace {
  /** The addresses which the declaring config accepts for the name */
  addresses: Set<string>;
  root: string;
}

function aliasPlace(entry: string | RegistryAliasEntry): AliasPlace {
  const { url, fallbackUrl, root }: RegistryAliasEntry =
    typeof entry === 'string' ? { url: entry } : entry;
  const urls = fallbackUrl === undefined ? [url] : [url, fallbackUrl];
  return {
    addresses: new Set(urls.map(policyAddress)),
    root: trimSlashes(root ?? ''),
  };
}

/**
 * The places of a name which the declaring config defines, none when it does not. An alias
 * which the project redefines is a second place for what a policy protects, with its own
 * root.
 */
function ownPlaces(scope: MatchScope, name: string, match: AddressMatch): AliasPlace[] {
  const entry = Object.hasOwn(scope.registries, name) ? scope.registries[name] : undefined;
  if (entry === undefined) return [];
  const declared = aliasPlace(entry);
  const redefined = scope.projectRegistries ?? {};
  if (match === 'every' || !Object.hasOwn(redefined, name)) return [declared];
  return [declared, aliasPlace(redefined[name]!)];
}

function covers(
  accepted: ReadonlySet<string>,
  addresses: readonly string[],
  match: AddressMatch
): boolean {
  if (match === 'every') return addresses.every((address) => accepted.has(address));
  const anyway = new Set([...accepted].map(anyTransport));
  return addresses.some((address) => anyway.has(anyTransport(address)));
}

/** The addresses an address entry accepts: itself, and the fallbacks declared for it. */
function addressesOf(entry: string, scope: PolicyScope): Set<string> {
  const address = policyAddress(entry);
  const accepted = new Set([address]);
  for (const declared of Object.values(scope.registries)) {
    const place = aliasPlace(declared);
    if (place.addresses.has(address)) place.addresses.forEach((other) => accepted.add(other));
  }
  return accepted;
}

/**
 * The `@name` folder of the configured registry which holds the file, when a name means it.
 * A repointed registry keeps its names for what a policy protects, and loses them for what
 * it accepts.
 */
function registryFolder(
  origin: FileOrigin,
  scope: MatchScope,
  match: AddressMatch
): string | undefined {
  if (origin.kind !== 'registry' || (scope.registryRepointed && match === 'every')) {
    return undefined;
  }
  const folder = origin.path.split('/')[0]!;
  return Object.hasOwn(scope.registries, folder) ? undefined : folder;
}

/**
 * Whether a file comes from the registry which an entry of a policy names: an address, or an
 * `@name`.
 */
export function isFromRegistry(
  origin: FileOrigin,
  entry: string,
  scope: MatchScope,
  match: AddressMatch = 'every'
): boolean {
  if (origin.kind === 'local') return false;
  const addresses = origin.repository?.addresses;
  if (!entry.startsWith('@')) {
    return addresses !== undefined && covers(addressesOf(entry, scope), addresses, match);
  }
  const places = ownPlaces(scope, entry, match);
  if (places.length > 0) {
    return (
      addresses !== undefined && places.some((place) => covers(place.addresses, addresses, match))
    );
  }
  return registryFolder(origin, scope, match) === entry;
}

/**
 * The names a `targetPattern` can reach a file by: the path of a local file, the folder of
 * the configured registry, the address of a repository, and each alias of the declaring
 * config which covers it. A pattern matches a group when it matches every name of it. A
 * local file has no name which starts with `@`.
 */
export function patternNames(
  origin: FileOrigin,
  scope: MatchScope,
  match: AddressMatch
): string[][] {
  if (origin.kind === 'local') return origin.path.startsWith('@') ? [] : [[origin.path]];
  const names: string[][] = [];
  if (origin.kind === 'registry' && registryFolder(origin, scope, match) !== undefined) {
    names.push([origin.path]);
  }
  const { repository } = origin;
  if (!repository) return names;
  const addressed = repository.addresses.map(
    (address) => `${match === 'every' ? address : anyTransport(address)}/${repository.path}`
  );
  names.push(...(match === 'every' ? [addressed] : addressed.map((name) => [name])));
  names.push(...aliasNames(repository, scope, match));
  return names;
}

/** The names of a repository file by each alias of the declaring config which covers it. */
function aliasNames(
  repository: { addresses: readonly string[]; path: string },
  scope: MatchScope,
  match: AddressMatch
): string[][] {
  return Object.keys(scope.registries).flatMap((name) =>
    ownPlaces(scope, name, match)
      .filter((alias) => covers(alias.addresses, repository.addresses, match))
      .map(({ root }) => {
        const inRoot = root !== '' && repository.path.startsWith(`${root}/`);
        return [`${name}/${inRoot ? repository.path.slice(root.length + 1) : repository.path}`];
      })
  );
}

/** How a finding names where a file comes from. No address holds a user part. */
export function originLabel(origin: FileOrigin): string {
  if (origin.kind === 'local') return origin.path;
  if (origin.repository) return origin.repository.addresses.join(', ');
  // A repository file always has its repository
  if (origin.kind !== 'registry') return '';
  return origin.path.split('/')[0]!;
}
