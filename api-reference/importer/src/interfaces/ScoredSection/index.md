# ScoredSection

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ScoredSection

Defined in: [importer/src/confidence.ts:7](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L7)

## Extended by

- [`SourcedSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/SourcedSection/index.md)

## Properties

### confidence

> **confidence**: `number`

Defined in: [importer/src/confidence.ts:15](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L15)

***

### content

> **content**: `string`

Defined in: [importer/src/confidence.ts:9](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L9)

***

### heading

> **heading**: `string`

Defined in: [importer/src/confidence.ts:8](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L8)

***

### headingLine?

> `optional` **headingLine?**: `string`

Defined in: [importer/src/confidence.ts:11](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L11)

The heading to write above the content, when the block is text.

***

### isTitle?

> `optional` **isTitle?**: `boolean`

Defined in: [importer/src/confidence.ts:13](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L13)

Set for the title of a file, which stands above its other sections.

***

### level

> **level**: [`ConfidenceLevel`](https://getpromptscript.dev/api-reference/importer/src/enumerations/ConfidenceLevel/index.md)

Defined in: [importer/src/confidence.ts:16](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L16)

***

### metadata?

> `optional` **metadata?**: `Record`\<`string`, `unknown`\>

Defined in: [importer/src/confidence.ts:18](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L18)

Optional metadata propagated from parser.

***

### targetBlock

> **targetBlock**: `string`

Defined in: [importer/src/confidence.ts:14](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/importer/src/confidence.ts#L14)