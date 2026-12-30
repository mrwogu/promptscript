# FileReport

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FileReport

Defined in: [importer/src/multi-importer.ts:10](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L10)

## Properties

### confidence

> **confidence**: `number`

Defined in: [importer/src/multi-importer.ts:13](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L13)

***

### empty?

> `optional` **empty?**: `boolean`

Defined in: [importer/src/multi-importer.ts:20](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L20)

Set when the file has frontmatter and no text, so there is nothing to import.

***

### file

> **file**: `string`

Defined in: [importer/src/multi-importer.ts:11](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L11)

***

### pointsTo?

> `optional` **pointsTo?**: `string`[]

Defined in: [importer/src/multi-importer.ts:18](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L18)

Set when the file only references other files of the same import (`@AGENTS.md`), so it
has no sections of its own. Holds the paths of those files.

***

### sectionCount

> **sectionCount**: `number`

Defined in: [importer/src/multi-importer.ts:12](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/importer/src/multi-importer.ts#L12)