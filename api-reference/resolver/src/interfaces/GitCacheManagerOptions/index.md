# GitCacheManagerOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: GitCacheManagerOptions

Defined in: [resolver/src/git-cache-manager.ts:53](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-cache-manager.ts#L53)

Options for GitCacheManager.

## Properties

### cacheDir?

> `optional` **cacheDir?**: `string`

Defined in: [resolver/src/git-cache-manager.ts:58](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-cache-manager.ts#L58)

Base directory for cache storage.
Defaults to ~/.promptscript/.cache/git

***

### ttl?

> `optional` **ttl?**: `number`

Defined in: [resolver/src/git-cache-manager.ts:65](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-cache-manager.ts#L65)

Time-to-live in milliseconds for cached entries.
After this time, the cache is considered stale.

#### Default

```ts
3600000 (1 hour)
```