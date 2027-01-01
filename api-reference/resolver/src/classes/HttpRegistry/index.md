# HttpRegistry

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: HttpRegistry

Defined in: [resolver/src/registry.ts:252](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L252)

Registry implementation backed by HTTP.

## Implements

- [`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md)

## Constructors

### Constructor

> **new HttpRegistry**(`options`): `HttpRegistry`

Defined in: [resolver/src/registry.ts:262](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L262)

#### Parameters

##### options

[`HttpRegistryOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/HttpRegistryOptions/index.md)

#### Returns

`HttpRegistry`

## Methods

### clearCache()

> **clearCache**(): `void`

Defined in: [resolver/src/registry.ts:500](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L500)

Clear the cache.

#### Returns

`void`

***

### exists()

> **exists**(`path`): `Promise`\<`boolean`\>

Defined in: [resolver/src/registry.ts:472](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L472)

Check if a file exists in the registry.

#### Parameters

##### path

`string`

Path to check

#### Returns

`Promise`\<`boolean`\>

True if the file exists, false if the registry does not have it

#### Throws

When the registry cannot be read, so that nobody takes this for a missing file

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`exists`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#exists)

***

### fetch()

> **fetch**(`path`): `Promise`\<`string`\>

Defined in: [resolver/src/registry.ts:440](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L440)

Fetch the content of a file from the registry.

#### Parameters

##### path

`string`

Path to the file (relative to registry root)

#### Returns

`Promise`\<`string`\>

File content as string

#### Throws

FileNotFoundError if the file doesn't exist

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`fetch`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#fetch)

***

### list()

> **list**(`path`): `Promise`\<`string`[]\>

Defined in: [resolver/src/registry.ts:483](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L483)

List files in a directory.

#### Parameters

##### path

`string`

Directory path

#### Returns

`Promise`\<`string`[]\>

Array of file/directory names, empty if the registry does not have the directory

#### Throws

When the registry cannot be read, so that nobody takes this for an empty directory

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`list`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#list)