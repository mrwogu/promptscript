# MultiImportResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MultiImportResult

Defined in: [importer/src/multi-importer.ts:23](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L23)

## Properties

### deduplicatedCount

> **deduplicatedCount**: `number`

Defined in: [importer/src/multi-importer.ts:26](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L26)

***

### files

> **files**: `Map`\<`string`, `string`\>

Defined in: [importer/src/multi-importer.ts:24](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L24)

***

### overallConfidence

> **overallConfidence**: `number`

Defined in: [importer/src/multi-importer.ts:27](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L27)

***

### perFileReports

> **perFileReports**: [`FileReport`](https://getpromptscript.dev/api-reference/importer/src/interfaces/FileReport/index.md)[]

Defined in: [importer/src/multi-importer.ts:25](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L25)

***

### scopedRules

> **scopedRules**: `object`[]

Defined in: [importer/src/multi-importer.ts:30](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L30)

The `@guards` entries with their source files.

#### file

> **file**: `string`

#### name

> **name**: `string`

***

### warnings

> **warnings**: `string`[]

Defined in: [importer/src/multi-importer.ts:28](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/importer/src/multi-importer.ts#L28)