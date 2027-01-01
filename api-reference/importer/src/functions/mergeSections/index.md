# mergeSections()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: mergeSections()

> **mergeSections**(`sections`, `blockFor?`): [`MergeResult`](https://getpromptscript.dev/api-reference/importer/src/interfaces/MergeResult/index.md)

Defined in: [importer/src/merger.ts:63](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/importer/src/merger.ts#L63)

Join the sections of all files by block.

## Parameters

### sections

[`SourcedSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/SourcedSection/index.md)[]

Sections of all files

### blockFor?

`Readonly`\<`Record`\<`string`, `string`\>\> = `{}`

Another block for the sections of a block

## Returns

[`MergeResult`](https://getpromptscript.dev/api-reference/importer/src/interfaces/MergeResult/index.md)