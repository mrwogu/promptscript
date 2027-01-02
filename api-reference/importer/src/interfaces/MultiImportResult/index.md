# MultiImportResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MultiImportResult

Defined in: [importer/src/multi-importer.ts:26](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L26)

## Properties

### deduplicatedCount

> **deduplicatedCount**: `number`

Defined in: [importer/src/multi-importer.ts:29](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L29)

***

### files

> **files**: `Map`\<`string`, `string`\>

Defined in: [importer/src/multi-importer.ts:27](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L27)

***

### overallConfidence

> **overallConfidence**: `number`

Defined in: [importer/src/multi-importer.ts:30](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L30)

***

### perFileReports

> **perFileReports**: [`FileReport`](https://getpromptscript.dev/api-reference/importer/src/interfaces/FileReport/index.md)[]

Defined in: [importer/src/multi-importer.ts:28](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L28)

***

### scopedRules

> **scopedRules**: `object`[]

Defined in: [importer/src/multi-importer.ts:33](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L33)

The `@guards` entries with their source files.

#### file

> **file**: `string`

#### name

> **name**: `string`

#### onlyFor?

> `optional` **onlyFor?**: readonly `string`[]

***

### warnings

> **warnings**: `string`[]

Defined in: [importer/src/multi-importer.ts:31](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L31)