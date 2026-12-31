# LoaderOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: LoaderOptions

Defined in: [resolver/src/loader.ts:77](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L77)

Options for the file loader.

## Extended by

- [`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md)

## Properties

### localPath?

> `optional` **localPath?**: `string`

Defined in: [resolver/src/loader.ts:81](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L81)

Base path for local/relative file resolution (defaults to projectRoot, then cwd)

***

### lockfile?

> `optional` **lockfile?**: [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [resolver/src/loader.ts:89](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L89)

Lockfile for pinning remote dependencies

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/loader.ts:83](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L83)

Project root used as the traversal safety boundary

***

### registries?

> `optional` **registries?**: [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [resolver/src/loader.ts:87](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L87)

Registry alias configuration for remote imports

***

### registry?

> `optional` **registry?**: [`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md)

Defined in: [resolver/src/loader.ts:85](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L85)

Optional Registry implementation for file fetching

***

### registryPath

> **registryPath**: `string`

Defined in: [resolver/src/loader.ts:79](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L79)

Base path for registry lookups (@namespace/...)