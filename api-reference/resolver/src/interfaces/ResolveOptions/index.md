# ResolveOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ResolveOptions

Defined in: [resolver/src/index.ts:242](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/index.ts#L242)

Options for standalone resolve function.

## Extends

- [`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md)

## Properties

### cache?

> `optional` **cache?**: `boolean`

Defined in: [resolver/src/resolver.ts:463](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L463)

Whether to cache resolved ASTs. Defaults to true.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`cache`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#cache)

***

### cacheDir?

> `optional` **cacheDir?**: `string`

Defined in: [resolver/src/resolver.ts:473](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L473)

Base directory for the registry cache (defaults to ~/.promptscript/cache)

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`cacheDir`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#cachedir)

***

### guardRequiresDepth?

> `optional` **guardRequiresDepth?**: `number`

Defined in: [resolver/src/resolver.ts:471](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L471)

Maximum depth for guard requires resolution. Defaults to 3.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`guardRequiresDepth`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#guardrequiresdepth)

***

### knownRepositories?

> `optional` **knownRepositories?**: readonly `string`[]

Defined in: [resolver/src/resolver.ts:459](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L459)

Repositories which a registry file may import, beside those of `registries`, the
lockfile and the imports of the project files.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`knownRepositories`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#knownrepositories)

***

### localPath?

> `optional` **localPath?**: `string`

Defined in: [resolver/src/loader.ts:81](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L81)

Base path for local/relative file resolution (defaults to projectRoot, then cwd)

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`localPath`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#localpath)

***

### lockfile?

> `optional` **lockfile?**: [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [resolver/src/loader.ts:89](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L89)

Lockfile for pinning remote dependencies

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`lockfile`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#lockfile)

***

### logger?

> `optional` **logger?**: [`Logger`](https://getpromptscript.dev/api-reference/core/src/interfaces/Logger/index.md)

Defined in: [resolver/src/resolver.ts:467](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L467)

Logger for verbose/debug output

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`logger`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#logger)

***

### onRegistryImport?

> `optional` **onRegistryImport?**: (`repoUrl`, `version`, `from?`) => `Promise`\<`void`\>

Defined in: [resolver/src/resolver.ts:454](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L454)

Called before each import from a Git repository is looked up in the lockfile,
also for the imports of registry files. `prs lock` adds the pin here.

#### Parameters

##### repoUrl

`string`

##### version

`string`

##### from?

`string`

#### Returns

`Promise`\<`void`\>

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`onRegistryImport`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#onregistryimport)

***

### projectEntries?

> `optional` **projectEntries?**: readonly `string`[]

Defined in: [resolver/src/resolver.ts:461](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L461)

Entry files of the project, whose imports are known also when another file is resolved.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`projectEntries`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#projectentries)

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/loader.ts:83](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L83)

Project root used as the traversal safety boundary

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`projectRoot`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#projectroot)

***

### readOnly?

> `optional` **readOnly?**: `boolean`

Defined in: [resolver/src/resolver.ts:465](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L465)

Refuse remote registry clones and cache metadata writes.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`readOnly`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#readonly)

***

### referenceRoots?

> `optional` **referenceRoots?**: `Record`\<`string`, `string`[]\>

Defined in: [resolver/src/resolver.ts:479](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L479)

Repository roots that use a cache layout other than RegistryCache

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`referenceRoots`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#referenceroots)

***

### registries?

> `optional` **registries?**: [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [resolver/src/loader.ts:87](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L87)

Registry alias configuration for remote imports

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`registries`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#registries)

***

### registry?

> `optional` **registry?**: [`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md)

Defined in: [resolver/src/loader.ts:85](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L85)

Optional Registry implementation for file fetching

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#registry)

***

### registryPath

> **registryPath**: `string`

Defined in: [resolver/src/loader.ts:79](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/loader.ts#L79)

Base path for registry lookups (@namespace/...)

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`registryPath`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#registrypath)

***

### registryRepository?

> `optional` **registryRepository?**: `object`

Defined in: [resolver/src/resolver.ts:475](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L475)

The Git repository which `registryPath` is a checkout of, when the registry is one

#### directory

> **directory**: `string`

#### urls

> **urls**: readonly `string`[]

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`registryRepository`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#registryrepository)

***

### resolver?

> `optional` **resolver?**: `Resolver`

Defined in: [resolver/src/index.ts:244](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/index.ts#L244)

Reuse an existing resolver instance

***

### skills?

> `optional` **skills?**: [`NativeSkillOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/NativeSkillOptions/index.md)

Defined in: [resolver/src/resolver.ts:469](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L469)

Options for native skill resolution

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`skills`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#skills)

***

### skillTargets?

> `optional` **skillTargets?**: `Record`\<`string`, `string`\>

Defined in: [resolver/src/resolver.ts:485](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L485)

Map from `@use` source `path.raw` to a target output directory.
Provides a config-driven default for skills imported via

#### Use

when no
inline `into "<path>"` clause is present on the directive.

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`skillTargets`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#skilltargets)

***

### vendorDir?

> `optional` **vendorDir?**: `string`

Defined in: [resolver/src/resolver.ts:477](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/resolver.ts#L477)

Vendored registry directory to prefer over cache and network access

#### Inherited from

[`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md).[`vendorDir`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md#vendordir)