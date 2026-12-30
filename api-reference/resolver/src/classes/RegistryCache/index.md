# RegistryCache

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: RegistryCache

Defined in: [resolver/src/registry-cache.ts:123](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L123)

Hierarchical cache for registry imports.
Layout: <baseDir>/checkouts/<host>/<owner>/<repo>/<folder of the version>/
Separate from the existing GitCacheManager flat hash cache.

## Constructors

### Constructor

> **new RegistryCache**(`baseDir`): `RegistryCache`

Defined in: [resolver/src/registry-cache.ts:124](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L124)

#### Parameters

##### baseDir

`string`

#### Returns

`RegistryCache`

## Methods

### getCachePath()

> **getCachePath**(`repoUrl`, `version`): `string`

Defined in: [resolver/src/registry-cache.ts:126](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L126)

#### Parameters

##### repoUrl

`string`

##### version

`string`

#### Returns

`string`

***

### getMeta()

> **getMeta**(`repoUrl`, `version`): `Promise`\<`CacheMeta` \| `null`\>

Defined in: [resolver/src/registry-cache.ts:171](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L171)

#### Parameters

##### repoUrl

`string`

##### version

`string`

#### Returns

`Promise`\<`CacheMeta` \| `null`\>

***

### getTagsMeta()

> **getTagsMeta**(`repoUrl`): `Promise`\<\{ `fetchedAt`: `number`; `tags`: `string`[]; \} \| `null`\>

Defined in: [resolver/src/registry-cache.ts:183](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L183)

Get cached tag list for a repo (for semver range resolution)

#### Parameters

##### repoUrl

`string`

#### Returns

`Promise`\<\{ `fetchedAt`: `number`; `tags`: `string`[]; \} \| `null`\>

***

### has()

> **has**(`repoUrl`, `version`): `Promise`\<`boolean`\>

Defined in: [resolver/src/registry-cache.ts:140](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L140)

#### Parameters

##### repoUrl

`string`

##### version

`string`

#### Returns

`Promise`\<`boolean`\>

***

### isStale()

> **isStale**(`repoUrl`, `version`, `ttlMs`): `Promise`\<`boolean`\>

Defined in: [resolver/src/registry-cache.ts:155](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L155)

#### Parameters

##### repoUrl

`string`

##### version

`string`

##### ttlMs

`number`

#### Returns

`Promise`\<`boolean`\>

***

### set()

> **set**(`repoUrl`, `version`, `commit`): `Promise`\<`string`\>

Defined in: [resolver/src/registry-cache.ts:148](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L148)

#### Parameters

##### repoUrl

`string`

##### version

`string`

##### commit

`string`

#### Returns

`Promise`\<`string`\>

***

### setTagsMeta()

> **setTagsMeta**(`repoUrl`, `tags`): `Promise`\<`void`\>

Defined in: [resolver/src/registry-cache.ts:195](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/registry-cache.ts#L195)

Cache tag list for a repo

#### Parameters

##### repoUrl

`string`

##### tags

`string`[]

#### Returns

`Promise`\<`void`\>