# VirtualFileSystem

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: VirtualFileSystem

Defined in: [browser-compiler/src/virtual-fs.ts:13](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L13)

Virtual file system for storing and retrieving files in memory.

## Constructors

### Constructor

> **new VirtualFileSystem**(`initialFiles?`): `VirtualFileSystem`

Defined in: [browser-compiler/src/virtual-fs.ts:16](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L16)

#### Parameters

##### initialFiles?

`Map`\<`string`, `string`\> \| `Record`\<`string`, `string`\>

#### Returns

`VirtualFileSystem`

## Accessors

### size

#### Get Signature

> **get** **size**(): `number`

Defined in: [browser-compiler/src/virtual-fs.ts:117](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L117)

Get the number of files in the virtual file system.

##### Returns

`number`

## Methods

### clear()

> **clear**(): `void`

Defined in: [browser-compiler/src/virtual-fs.ts:110](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L110)

Clear all files from the virtual file system.

#### Returns

`void`

***

### clone()

> **clone**(): `VirtualFileSystem`

Defined in: [browser-compiler/src/virtual-fs.ts:142](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L142)

Clone this virtual file system.

#### Returns

`VirtualFileSystem`

***

### delete()

> **delete**(`path`): `boolean`

Defined in: [browser-compiler/src/virtual-fs.ts:85](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L85)

Delete a file from the virtual file system.

#### Parameters

##### path

`string`

#### Returns

`boolean`

***

### exists()

> **exists**(`path`): `boolean`

Defined in: [browser-compiler/src/virtual-fs.ts:55](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L55)

Check if a file exists in the virtual file system.

#### Parameters

##### path

`string`

#### Returns

`boolean`

***

### glob()

> **glob**(`pattern`): `string`[]

Defined in: [browser-compiler/src/virtual-fs.ts:100](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L100)

List files matching a glob-like pattern.
Supports basic patterns like "*.prs" and "**/*.prs".

#### Parameters

##### pattern

`string`

#### Returns

`string`[]

***

### list()

> **list**(): `string`[]

Defined in: [browser-compiler/src/virtual-fs.ts:92](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L92)

List all files in the virtual file system.

#### Returns

`string`[]

***

### merge()

> **merge**(`other`): `void`

Defined in: [browser-compiler/src/virtual-fs.ts:150](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L150)

Merge another virtual file system into this one.
Files from the other system will overwrite files in this system.

#### Parameters

##### other

`VirtualFileSystem`

#### Returns

`void`

***

### read()

> **read**(`path`): `string`

Defined in: [browser-compiler/src/virtual-fs.ts:64](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L64)

Read a file from the virtual file system.

#### Parameters

##### path

`string`

#### Returns

`string`

#### Throws

Error if the file does not exist

***

### toMap()

> **toMap**(): `Map`\<`string`, `string`\>

Defined in: [browser-compiler/src/virtual-fs.ts:124](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L124)

Get all files as a Map.

#### Returns

`Map`\<`string`, `string`\>

***

### toObject()

> **toObject**(): `Record`\<`string`, `string`\>

Defined in: [browser-compiler/src/virtual-fs.ts:131](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L131)

Get all files as a plain object.

#### Returns

`Record`\<`string`, `string`\>

***

### write()

> **write**(`path`, `content`): `void`

Defined in: [browser-compiler/src/virtual-fs.ts:78](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/browser-compiler/src/virtual-fs.ts#L78)

Write a file to the virtual file system.

#### Parameters

##### path

`string`

##### content

`string`

#### Returns

`void`