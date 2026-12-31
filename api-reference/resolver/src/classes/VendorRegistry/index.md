# VendorRegistry

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: VendorRegistry

Defined in: [resolver/src/vendor-registry.ts:25](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-registry.ts#L25)

Registry that reads from a local vendor directory (e.g. .promptscript/vendor/).
Used for offline/CI builds where network access is restricted.
Takes priority over network registries when placed first in a CompositeRegistry.

## Implements

- [`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md)

## Constructors

### Constructor

> **new VendorRegistry**(`vendorDir`): `VendorRegistry`

Defined in: [resolver/src/vendor-registry.ts:26](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-registry.ts#L26)

#### Parameters

##### vendorDir

`string`

#### Returns

`VendorRegistry`

## Methods

### exists()

> **exists**(`path`): `Promise`\<`boolean`\>

Defined in: [resolver/src/vendor-registry.ts:46](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-registry.ts#L46)

Check if a file exists in the vendor directory.

#### Parameters

##### path

`string`

Path relative to the vendor directory

#### Returns

`Promise`\<`boolean`\>

True if the file exists

#### Throws

When the vendor directory cannot be read

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`exists`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#exists)

***

### fetch()

> **fetch**(`path`): `Promise`\<`string`\>

Defined in: [resolver/src/vendor-registry.ts:35](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-registry.ts#L35)

Fetch the content of a vendored file.

#### Parameters

##### path

`string`

Path relative to the vendor directory

#### Returns

`Promise`\<`string`\>

File content as string

#### Throws

FileNotFoundError if the file is not in the vendor directory

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`fetch`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#fetch)

***

### list()

> **list**(`path`): `Promise`\<`string`[]\>

Defined in: [resolver/src/vendor-registry.ts:57](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-registry.ts#L57)

List entries in a vendor subdirectory.

#### Parameters

##### path

`string`

Directory path relative to the vendor directory

#### Returns

`Promise`\<`string`[]\>

Array of entry names, or empty array if directory does not exist

#### Throws

When the vendor directory cannot be read

#### Implementation of

[`Registry`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md).[`list`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/Registry/index.md#list)