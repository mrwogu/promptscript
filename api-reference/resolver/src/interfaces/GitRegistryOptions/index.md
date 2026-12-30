# GitRegistryOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: GitRegistryOptions

Defined in: [resolver/src/git-registry.ts:102](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L102)

Options for GitRegistry.

## Properties

### auth?

> `optional` **auth?**: [`GitAuthOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/GitAuthOptions/index.md)

Defined in: [resolver/src/git-registry.ts:118](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L118)

Authentication options

***

### cache?

> `optional` **cache?**: `object`

Defined in: [resolver/src/git-registry.ts:120](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L120)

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

Defined in: [resolver/src/git-registry.ts:116](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L116)

Cache directory override

***

### fallbackUrl?

> `optional` **fallbackUrl?**: `string`

Defined in: [resolver/src/git-registry.ts:110](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L110)

Fallback Git URL to try when the primary `url` fails with an auth error.
Useful when the registry references an HTTPS URL but the user authenticates
via SSH (or vice versa).

***

### path?

> `optional` **path?**: `string`

Defined in: [resolver/src/git-registry.ts:114](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L114)

Subdirectory within the repository to use as registry root

***

### ref?

> `optional` **ref?**: `string`

Defined in: [resolver/src/git-registry.ts:112](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L112)

Git ref to checkout (branch/tag/commit). Defaults to 'main'

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [resolver/src/git-registry.ts:127](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L127)

Request timeout in milliseconds for Git operations. Defaults to 60000 (1 minute)

***

### url

> **url**: `string`

Defined in: [resolver/src/git-registry.ts:104](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L104)

Git repository URL