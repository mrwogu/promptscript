# GitCacheManager

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: GitCacheManager

Defined in: [resolver/src/git-cache-manager.ts:94](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L94)

Manager for Git repository cache.

## Constructors

### Constructor

> **new GitCacheManager**(`options?`): `GitCacheManager`

Defined in: [resolver/src/git-cache-manager.ts:98](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L98)

#### Parameters

##### options?

[`GitCacheManagerOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/GitCacheManagerOptions/index.md) = `{}`

#### Returns

`GitCacheManager`

## Methods

### cleanupStale()

> **cleanupStale**(): `Promise`\<`number`\>

Defined in: [resolver/src/git-cache-manager.ts:268](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L268)

Remove all stale cache entries.

#### Returns

`Promise`\<`number`\>

Number of entries removed

***

### clear()

> **clear**(): `Promise`\<`void`\>

Defined in: [resolver/src/git-cache-manager.ts:282](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L282)

Remove all cache entries.

#### Returns

`Promise`\<`void`\>

***

### get()

> **get**(`url`, `ref`, `folder?`): `Promise`\<[`CacheEntry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CacheEntry/index.md) \| `null`\>

Defined in: [resolver/src/git-cache-manager.ts:142](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L142)

Get a cache entry if it exists.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

##### folder?

`string`

The folder which holds the checkout; the cache directory by default

#### Returns

`Promise`\<[`CacheEntry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CacheEntry/index.md) \| `null`\>

Cache entry or null if not found

***

### getCachePath()

> **getCachePath**(`url`, `ref`): `string`

Defined in: [resolver/src/git-cache-manager.ts:110](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L110)

Get the cache directory for a given URL and ref.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

#### Returns

`string`

Path to the cache directory

***

### getSize()

> **getSize**(): `Promise`\<`number`\>

Defined in: [resolver/src/git-cache-manager.ts:293](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L293)

Get the total size of the cache in bytes.

#### Returns

`Promise`\<`number`\>

Total cache size in bytes

***

### isValid()

> **isValid**(`url`, `ref`): `Promise`\<`boolean`\>

Defined in: [resolver/src/git-cache-manager.ts:129](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L129)

Check if a cache entry exists and is not stale.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

#### Returns

`Promise`\<`boolean`\>

True if cache is valid (exists and not stale)

***

### list()

> **list**(): `Promise`\<[`CacheEntry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CacheEntry/index.md)[]\>

Defined in: [resolver/src/git-cache-manager.ts:238](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L238)

List all cache entries.

#### Returns

`Promise`\<[`CacheEntry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CacheEntry/index.md)[]\>

Array of cache entries

***

### remove()

> **remove**(`url`, `ref`): `Promise`\<`void`\>

Defined in: [resolver/src/git-cache-manager.ts:225](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L225)

Remove a cache entry.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

#### Returns

`Promise`\<`void`\>

***

### set()

> **set**(`url`, `ref`, `commitHash`, `folder?`): `Promise`\<`string`\>

Defined in: [resolver/src/git-cache-manager.ts:172](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L172)

Create or update a cache entry.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

##### commitHash

`string`

Current commit hash

##### folder?

`string`

The folder which holds the checkout; the cache directory by default

#### Returns

`Promise`\<`string`\>

The folder

***

### touch()

> **touch**(`url`, `ref`, `commitHash?`): `Promise`\<`void`\>

Defined in: [resolver/src/git-cache-manager.ts:203](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-cache-manager.ts#L203)

Update the lastUpdated timestamp for an existing cache entry.

#### Parameters

##### url

`string`

Git repository URL

##### ref

`string`

Git ref (branch/tag/commit)

##### commitHash?

`string`

Optional new commit hash (if fetch resulted in update)

#### Returns

`Promise`\<`void`\>