# GitRegistryOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: GitRegistryOptions

Defined in: [resolver/src/git-registry.ts:174](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L174)

Options for GitRegistry.

## Properties

### auth?

> `optional` **auth?**: [`GitAuthOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/GitAuthOptions/index.md)

Defined in: [resolver/src/git-registry.ts:190](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L190)

Authentication options

***

### cache?

> `optional` **cache?**: `object`

Defined in: [resolver/src/git-registry.ts:192](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L192)

Cache configuration

#### enabled?

> `optional` **enabled?**: `boolean`

Whether caching is enabled. Defaults to true

#### ttl?

> `optional` **ttl?**: `number`

Cache TTL in milliseconds. Defaults to 1 hour

***

### cacheDir?

> `optional` **cacheDir?**: `string`

Defined in: [resolver/src/git-registry.ts:188](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L188)

Cache directory override

***

### fallbackUrl?

> `optional` **fallbackUrl?**: `string`

Defined in: [resolver/src/git-registry.ts:182](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L182)

Fallback Git URL to try when the primary `url` fails with an auth error.
Useful when the registry references an HTTPS URL but the user authenticates
via SSH (or vice versa).

***

### path?

> `optional` **path?**: `string`

Defined in: [resolver/src/git-registry.ts:186](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L186)

Subdirectory within the repository to use as registry root

***

### ref?

> `optional` **ref?**: `string`

Defined in: [resolver/src/git-registry.ts:184](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L184)

Git ref to checkout (branch/tag/commit). Defaults to 'main'

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [resolver/src/git-registry.ts:199](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L199)

Request timeout in milliseconds for Git operations. Defaults to 60000 (1 minute)

***

### url

> **url**: `string`

Defined in: [resolver/src/git-registry.ts:176](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-registry.ts#L176)

Git repository URL