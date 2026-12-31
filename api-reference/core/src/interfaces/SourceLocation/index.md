# SourceLocation

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SourceLocation

Defined in: [core/src/types/source.ts:16](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L16)

Represents a location in source code.

## Properties

### \[OTHER\_PLACES\]?

> `optional` **\[OTHER\_PLACES\]?**: readonly `SourceLocation`[]

Defined in: [core/src/types/source.ts:28](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L28)

Where the same value is written too, for example an equal item of two joined lists.

***

### \[TEXT\_PARTS\]?

> `optional` **\[TEXT\_PARTS\]?**: readonly [`TextPart`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextPart/index.md)[]

Defined in: [core/src/types/source.ts:26](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L26)

The texts a joined text was made of, so that each keeps its own position.

***

### column

> **column**: `number`

Defined in: [core/src/types/source.ts:22](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L22)

Column number (1-indexed)

***

### file

> **file**: `string`

Defined in: [core/src/types/source.ts:18](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L18)

File path

***

### line

> **line**: `number`

Defined in: [core/src/types/source.ts:20](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L20)

Line number (1-indexed)

***

### offset?

> `optional` **offset?**: `number`

Defined in: [core/src/types/source.ts:24](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/source.ts#L24)

Byte offset from start of file