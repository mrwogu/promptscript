# LoaderOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: LoaderOptions

Defined in: [resolver/src/loader.ts:78](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L78)

Options for the file loader.

## Extended by

- [`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md)

## Properties

### localPath?

> `optional` **localPath?**: `string`

Defined in: [resolver/src/loader.ts:82](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L82)

Base path for local/relative file resolution (defaults to projectRoot, then cwd)

***

### lockfile?

> `optional` **lockfile?**: [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [resolver/src/loader.ts:90](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L90)

Lockfile for pinning remote dependencies

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/loader.ts:84](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L84)

Project root used as the traversal safety boundary

***

### registries?

> `optional` **registries?**: [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [resolver/src/loader.ts:88](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L88)

Registry alias configuration for remote imports

***

### registry?

> `optional` **registry?**: [`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md)

Defined in: [resolver/src/loader.ts:86](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L86)

Optional Registry implementation for file fetching

***

### registryPath

> **registryPath**: `string`

Defined in: [resolver/src/loader.ts:80](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L80)

Base path for registry lookups (@namespace/...)