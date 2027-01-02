# FileLoader

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: FileLoader

Defined in: [resolver/src/loader.ts:96](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L96)

File loader for loading and resolving PromptScript files.

## Constructors

### Constructor

> **new FileLoader**(`options`): `FileLoader`

Defined in: [resolver/src/loader.ts:102](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L102)

#### Parameters

##### options

[`LoaderOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/LoaderOptions/index.md)

#### Returns

`FileLoader`

## Methods

### getLocalPath()

> **getLocalPath**(): `string`

Defined in: [resolver/src/loader.ts:295](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L295)

Get the local path.

#### Returns

`string`

***

### getProjectRoot()

> **getProjectRoot**(): `string`

Defined in: [resolver/src/loader.ts:302](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L302)

Get the project root used as the traversal safety boundary.

#### Returns

`string`

***

### getRegistryPath()

> **getRegistryPath**(): `string`

Defined in: [resolver/src/loader.ts:288](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L288)

Get the registry path.

#### Returns

`string`

***

### load()

> **load**(`path`): `Promise`\<`string`\>

Defined in: [resolver/src/loader.ts:121](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L121)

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

Defined in: [resolver/src/loader.ts:216](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L216)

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

Defined in: [resolver/src/loader.ts:179](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/loader.ts#L179)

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