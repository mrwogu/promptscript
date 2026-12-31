# FileLoader

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: FileLoader

Defined in: [resolver/src/loader.ts:95](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L95)

File loader for loading and resolving PromptScript files.

## Constructors

### Constructor

> **new FileLoader**(`options`): `FileLoader`

Defined in: [resolver/src/loader.ts:101](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L101)

#### Parameters

##### options

[`LoaderOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/LoaderOptions/index.md)

#### Returns

`FileLoader`

## Methods

### getLocalPath()

> **getLocalPath**(): `string`

Defined in: [resolver/src/loader.ts:292](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L292)

Get the local path.

#### Returns

`string`

***

### getProjectRoot()

> **getProjectRoot**(): `string`

Defined in: [resolver/src/loader.ts:299](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L299)

Get the project root used as the traversal safety boundary.

#### Returns

`string`

***

### getRegistryPath()

> **getRegistryPath**(): `string`

Defined in: [resolver/src/loader.ts:285](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L285)

Get the registry path.

#### Returns

`string`

***

### load()

> **load**(`path`): `Promise`\<`string`\>

Defined in: [resolver/src/loader.ts:120](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L120)

Load file content from disk.

#### Parameters

##### path

`string`

Absolute path to the file

#### Returns

`Promise`\<`string`\>

File content as string

#### Throws

FileNotFoundError if file doesn't exist

***

### resolveRef()

> **resolveRef**(`ref`, `fromFile`): `string`

Defined in: [resolver/src/loader.ts:213](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L213)

Resolve a PathReference to an absolute path.

#### Parameters

##### ref

[`PathReference`](https://getpromptscript.dev/api-reference/core/src/interfaces/PathReference/index.md)

PathReference from AST

##### fromFile

`string`

File containing the reference (for relative resolution)

#### Returns

`string`

Absolute filesystem path

***

### toAbsolutePath()

> **toAbsolutePath**(`path`): `string`

Defined in: [resolver/src/loader.ts:176](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/loader.ts#L176)

Convert a path string to an absolute path.

Handles:
- Already absolute paths (start with /)
- Registry paths (@namespace/path)
- Relative paths (./path, ../path, or bare path)

#### Parameters

##### path

`string`

Path to convert

#### Returns

`string`

Absolute filesystem path