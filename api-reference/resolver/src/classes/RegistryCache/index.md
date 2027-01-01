# RegistryCache

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: RegistryCache

Defined in: [resolver/src/registry-cache.ts:146](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L146)

Hierarchical cache for registry imports.
Layout: <baseDir>/checkouts/<host>/<owner>/<repo>/<folder of the version>/
Separate from the existing GitCacheManager flat hash cache.

## Constructors

### Constructor

> **new RegistryCache**(`baseDir`): `RegistryCache`

Defined in: [resolver/src/registry-cache.ts:147](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L147)

#### Parameters

##### baseDir

`string`

#### Returns

`RegistryCache`

## Methods

### getCachePath()

> **getCachePath**(`repoUrl`, `version`): `string`

Defined in: [resolver/src/registry-cache.ts:149](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L149)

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

Defined in: [resolver/src/registry-cache.ts:193](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L193)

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

Defined in: [resolver/src/registry-cache.ts:204](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L204)

Get cached tag list for a repo (for semver range resolution)

#### Parameters

##### repoUrl

`string`

#### Returns

`Promise`\<\{ `fetchedAt`: `number`; `tags`: `string`[]; \} \| `null`\>

***

### has()

> **has**(`repoUrl`, `version`): `Promise`\<`boolean`\>

Defined in: [resolver/src/registry-cache.ts:163](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L163)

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

Defined in: [resolver/src/registry-cache.ts:178](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L178)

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

Defined in: [resolver/src/registry-cache.ts:171](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L171)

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

Defined in: [resolver/src/registry-cache.ts:216](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry-cache.ts#L216)

Cache tag list for a repo

#### Parameters

##### repoUrl

`string`

##### tags

`string`[]

#### Returns

`Promise`\<`void`\>