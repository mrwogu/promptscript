# mergeSections()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: mergeSections()

> **mergeSections**(`sections`, `blockFor?`): [`MergeResult`](https://getpromptscript.dev/api-reference/importer/src/interfaces/MergeResult/index.md)

Defined in: [importer/src/merger.ts:63](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/merger.ts#L63)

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