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
  /** The registry which the declaring config sets, when it sets one */
  registry?: DeclaredRegistry;
}

/** A configured registry: a folder, or a folder of a Git repository. */
export type DeclaredRegistry = { directory: string } | { urls: readonly string[]; path: string };

/**
 * Key of the scope on a policy object. It is a symbol, so no config file can write it.
 */
export const POLICY_SCOPE: unique symbol = Symbol.for('promptscript.policyScope');

/** A policy object which can carry the scope of its declaring config. */
export interface ScopedPolicy {
  [POLICY_SCOPE]?: PolicyScope;
}

const DEFAULT_PORTS: Record<string, string> = {
  https: '443',
  http: '80',
  ssh: '22',
  git: '9418',
};

/**
 * The one spelling of the address a repository is fetched from: host and path, without user,
 * default port, query, fragment or `.git`. HTTPS and SSH give the same address. `http://`,
 * `git://` and local paths keep their scheme, so they never equal it. Text without a scheme
 * which is not the `host:path` form of SSH is a local path, as Git reads it.
 */
export function repositoryAddress(url: string): string {
  const text = url
    .trim()
    .replaceAll('\\', '/')
    .replace(/[?#].*$/, '');
  const written = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text);
  if (written) {
    return hostAndPath(written[1]!.toLowerCase(), text.slice(written[0].length));
  }
  // The `[user@]host:path` form of SSH. A single letter before the colon is a drive
  const scp = /^(?:[^/@]*@)?([^/:]{2,}):(.*)$/.exec(text);
  return scp
    ? hostAndPath('ssh', `${scp[1]}/${scp[2]!.replace(/^\/+/, '')}`)
    : `file://${trimmed(text)}`;
}

/**
 * The address an entry of a policy, or a URL of its config, names. Text without a scheme,
 * such as `github.com/company/standards`, is a network address there.
 */
export function policyAddress(entry: string): string {
  const text = entry.trim();
  const isShorthand = !text.includes(':') && /^[\w-]+(?:\.[\w-]+)+(?:\/|$)/.test(text);
  return repositoryAddress(isShorthand ? `https://${text}` : text);
}

function hostAndPath(scheme: string, rest: string): string {
  if (scheme === 'file') return `file://${trimmed(rest)}`;
  const slash = rest.indexOf('/');
  const authority = slash === -1 ? rest : rest.slice(0, slash);
  let host = authority.slice(authority.lastIndexOf('@') + 1).toLowerCase();
  const port = `:${DEFAULT_PORTS[scheme] ?? ''}`;
  if (host.endsWith(port)) host = host.slice(0, -port.length);
  const address = trimmed(`${host}${slash === -1 ? '' : rest.slice(slash)}`);
  return scheme === 'https' || scheme === 'ssh' ? address : `${scheme}://${address}`;
}

function trimmed(path: string): string {
  return path.replace(/\/+$/, '').replace(/\.git(?=\/|$)/, '');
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
  registryRepository?: { directory: string; urls: readonly string[] };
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
   * Whether the configured registry is the given one, and nothing else can provide it.
   */
  reads(declared: DeclaredRegistry): boolean {
    const { registryDirectory: directory, registryRepository: source } = this.options;
    if (directory === undefined) return false;
    if ('directory' in declared) {
      return !source && slashed(directory) === slashed(declared.directory);
    }
    if (!source) return false;
    const accepted = new Set(declared.urls.map(policyAddress));
    const inRepository = below(slashed(directory), slashed(source.directory)) ?? '';
    return (
      source.urls.every((url) => accepted.has(repositoryAddress(url))) &&
      inRepository === declared.path.replace(/^\/+|\/+$/g, '')
    );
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
            repository: {
              addresses: [...new Set(source.urls.map(repositoryAddress))],
              path: inRepository,
            },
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
