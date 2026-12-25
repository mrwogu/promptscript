import type { RegistriesConfig } from './types/registries.js';

/**
 * Where a resolved file comes from. Policies know a file by this record only, never by the
 * folders of the disk path.
 */
export type FileOrigin =
  /** A file of the project, or any file outside a registry. `path` is relative to the project */
  | { kind: 'local'; path: string }
  /** A file of the configured registry. `path` starts at the registry root */
  | { kind: 'registry'; path: string; repository?: RepositoryPlace }
  /** A file fetched from a Git repository, or its vendored copy */
  | { kind: 'repository'; repository: RepositoryPlace };

/** A file in a Git repository. */
export interface RepositoryPlace {
  /** Every address the repository may have been fetched from, the main one first */
  addresses: string[];
  /** Path of the file from the root of the repository */
  path: string;
}

/** The registries which a policy means by name, taken from the config which declares it. */
export interface PolicyScope {
  /** Aliases which the declaring config defines */
  registries: RegistriesConfig;
  /** The declaring config sets `registry`, and the project uses another one */
  registryRepointed?: boolean;
  /** `registry` as the declaring config sets it */
  registry?: unknown;
}

/**
 * Key of the scope on a policy object. It is a symbol, so no config file can write it.
 */
export const POLICY_SCOPE: unique symbol = Symbol.for('promptscript.policyScope');

/** A policy object which can carry the scope of its declaring config. */
export interface ScopedPolicy {
  [POLICY_SCOPE]?: PolicyScope;
}

/**
 * The one spelling of a repository address: host and path, without scheme, user, default
 * port, query, fragment or `.git`.
 */
export function repositoryAddress(url: string): string {
  let rest = url
    .trim()
    .replaceAll('\\', '/')
    .replace(/[?#].*$/, '');
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(rest)?.[1]?.toLowerCase();
  if (scheme === undefined) {
    // scp form: [user@]host:path
    rest = rest.replace(/^(?:[^/@]*@)?([^/:]+):(?!\d+(?:\/|$))/, '$1/');
  } else {
    rest = rest.slice(scheme.length + 3);
  }
  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  const path = slash === -1 ? '' : rest.slice(slash);
  const host = authority
    .slice(authority.lastIndexOf('@') + 1)
    .toLowerCase()
    .replace(/:(?:22|80|443)$/, '');
  return `${host}${path}`.replace(/\/+$/, '').replace(/\.git(?=\/|$)/, '');
}

/** Settings of an {@link OriginRecord}. Every directory and file is an absolute or virtual path. */
export interface OriginRecordOptions {
  /** Root of the project, for the paths of local files */
  projectRoot?: string;
  /** Aliases of the effective config, for a policy which carries no scope */
  registries?: RegistriesConfig;
  /**
   * Root of the configured registry. An empty string is the virtual registry, whose files
   * start with `@`.
   */
  registryDirectory?: string;
  /** The Git repository the configured registry is a checkout of */
  registryRepository?: { directory: string; url: string };
  /** Directories of fetched repositories. A file there is unknown until its repository is */
  fetchedDirectories?: readonly string[];
}

interface Checkout {
  directory: string;
  addresses: string[];
}

/**
 * The record of where each file of one resolution comes from.
 */
export class OriginRecord {
  private readonly checkouts: Checkout[] = [];

  constructor(private readonly options: OriginRecordOptions = {}) {}

  /** Aliases of the effective config. */
  get registries(): RegistriesConfig {
    return this.options.registries ?? {};
  }

  /**
   * Record a repository which was fetched, or vendored, into a directory.
   *
   * @param directory - Root of the checkout
   * @param urls - Every URL the content may come from, the one of the import first
   */
  addRepository(directory: string, urls: readonly string[]): void {
    const root = slashed(directory);
    const addresses = [...new Set(urls.map(repositoryAddress))];
    const known = this.checkouts.find((checkout) => checkout.directory === root);
    if (known) {
      known.addresses = [...new Set([...known.addresses, ...addresses])];
    } else {
      this.checkouts.push({ directory: root, addresses });
    }
  }

  /**
   * Where a file comes from, or undefined when the record cannot tell.
   *
   * @param file - A source file as the resolved AST names it
   */
  of(file: string): FileOrigin | undefined {
    const path = slashed(file);
    for (const checkout of this.checkouts) {
      const inside = below(path, checkout.directory);
      if (inside !== undefined) {
        return { kind: 'repository', repository: { addresses: checkout.addresses, path: inside } };
      }
    }
    return this.ofRegistry(path) ?? this.ofOther(path);
  }

  private ofRegistry(path: string): FileOrigin | undefined {
    const directory = this.options.registryDirectory;
    if (directory === undefined) return undefined;
    const inside = directory === '' ? path : below(path, slashed(directory));
    // Only a `@name` folder of the registry has a name
    if (!inside?.startsWith('@')) return undefined;
    const source = this.options.registryRepository;
    const inRepository = source && below(path, slashed(source.directory));
    return {
      kind: 'registry',
      path: inside,
      ...(source && inRepository !== undefined
        ? {
            repository: { addresses: [repositoryAddress(source.url)], path: inRepository },
          }
        : {}),
    };
  }

  private ofOther(path: string): FileOrigin | undefined {
    const fetched = this.options.fetchedDirectories ?? [];
    if (fetched.some((directory) => below(path, slashed(directory)) !== undefined)) {
      return undefined;
    }
    const root = this.options.projectRoot;
    return { kind: 'local', path: root === undefined ? path : relativeTo(path, slashed(root)) };
  }
}

function slashed(path: string): string {
  const forward = path.replaceAll('\\', '/');
  return forward.length > 1 ? forward.replace(/\/+$/, '') : forward;
}

/** The path below a directory, or undefined when the path is not below it. */
function below(path: string, directory: string): string | undefined {
  const prefix = directory.endsWith('/') ? directory : `${directory}/`;
  return path.startsWith(prefix) ? path.slice(prefix.length) : undefined;
}

function relativeTo(path: string, root: string): string {
  const inside = below(path, root);
  if (inside !== undefined) return inside;
  const from = root.split('/');
  const to = path.split('/');
  let shared = 0;
  while (shared < from.length && from[shared] === to[shared]) shared++;
  return shared === 0
    ? path
    : [...from.slice(shared).map(() => '..'), ...to.slice(shared)].join('/');
}
