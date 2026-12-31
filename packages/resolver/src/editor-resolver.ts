import { Resolver, type ResolverOptions } from './resolver.js';
import { withoutGit } from './without-git.js';

/**
 * Create a resolver for an editor. It starts no Git, uses no network and changes no file. A
 * registry is read only from the vendor folder or from the cache.
 *
 * Every result has the list `unverified`: the repositories whose files were read, but not
 * compared with the locked commit. Show it, and never write such a result to the disk.
 *
 * @param options - Resolver options. `readOnly` is always on.
 * @returns A new Resolver instance
 */
export function createEditorResolver(options: ResolverOptions): Resolver {
  return new Resolver(withoutGit(options));
}
