# OriginRecordOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OriginRecordOptions

Defined in: [core/src/file-origin.ts:104](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L104)

Settings of an [OriginRecord](https://getpromptscript.dev/api-reference/core/src/classes/OriginRecord/index.md). Every directory and file is an absolute or virtual path.

## Properties

### fetchedDirectories?

> `optional` **fetchedDirectories?**: readonly `string`[]

Defined in: [core/src/file-origin.ts:117](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L117)

Directories of fetched repositories. A file there is unknown until its repository is

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [core/src/file-origin.ts:106](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L106)

Root of the project, for the paths of local files

***

### registries?

> `optional` **registries?**: [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [core/src/file-origin.ts:108](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L108)

Aliases of the effective config, for a policy which carries no scope

***

### registryDirectory?

> `optional` **registryDirectory?**: `string`

Defined in: [core/src/file-origin.ts:113](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L113)

Root of the configured registry. An empty string is the virtual registry, whose files
start with `@`.

***

### registryRepository?

> `optional` **registryRepository?**: `object`

Defined in: [core/src/file-origin.ts:115](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/file-origin.ts#L115)

The Git repository the configured registry is a checkout of

#### directory

> **directory**: `string`

#### urls

> **urls**: readonly `string`[]