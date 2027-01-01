# CacheEntry

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CacheEntry

Defined in: [resolver/src/git-cache-manager.ts:41](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-cache-manager.ts#L41)

Cache entry with metadata and path information.

## Properties

### isStale

> **isStale**: `boolean`

Defined in: [resolver/src/git-cache-manager.ts:47](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-cache-manager.ts#L47)

Whether the cache is stale (beyond TTL)

***

### metadata

> **metadata**: [`CacheMetadata`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CacheMetadata/index.md)

Defined in: [resolver/src/git-cache-manager.ts:45](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-cache-manager.ts#L45)

Cache metadata

***

### path

> **path**: `string`

Defined in: [resolver/src/git-cache-manager.ts:43](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-cache-manager.ts#L43)

Path to the cached repository