# FileReport

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FileReport

Defined in: [importer/src/multi-importer.ts:13](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L13)

## Properties

### confidence

> **confidence**: `number`

Defined in: [importer/src/multi-importer.ts:16](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L16)

***

### empty?

> `optional` **empty?**: `boolean`

Defined in: [importer/src/multi-importer.ts:23](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L23)

Set when the file has frontmatter and no text, so there is nothing to import.

***

### file

> **file**: `string`

Defined in: [importer/src/multi-importer.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L14)

***

### pointsTo?

> `optional` **pointsTo?**: `string`[]

Defined in: [importer/src/multi-importer.ts:21](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L21)

Set when the file only references other files of the same import (`@AGENTS.md`), so it
has no sections of its own. Holds the paths of those files.

***

### sectionCount

> **sectionCount**: `number`

Defined in: [importer/src/multi-importer.ts:15](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/multi-importer.ts#L15)