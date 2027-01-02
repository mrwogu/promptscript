# SourcedSection

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SourcedSection

Defined in: [importer/src/merger.ts:17](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/merger.ts#L17)

## Extends

- [`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md)

## Properties

### confidence

> **confidence**: `number`

Defined in: [importer/src/confidence.ts:15](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L15)

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`confidence`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#confidence)

***

### content

> **content**: `string`

Defined in: [importer/src/confidence.ts:9](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L9)

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`content`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#content)

***

### heading

> **heading**: `string`

Defined in: [importer/src/confidence.ts:8](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L8)

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`heading`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#heading)

***

### headingLine?

> `optional` **headingLine?**: `string`

Defined in: [importer/src/confidence.ts:11](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L11)

The heading to write above the content, when the block is text.

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`headingLine`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#headingline)

***

### isTitle?

> `optional` **isTitle?**: `boolean`

Defined in: [importer/src/confidence.ts:13](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L13)

Set for the title of a file, which stands above its other sections.

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`isTitle`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#istitle)

***

### level

> **level**: [`ConfidenceLevel`](https://getpromptscript.dev/api-reference/importer/src/enumerations/ConfidenceLevel/index.md)

Defined in: [importer/src/confidence.ts:16](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L16)

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`level`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#level)

***

### metadata?

> `optional` **metadata?**: `Record`\<`string`, `unknown`\>

Defined in: [importer/src/confidence.ts:18](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L18)

Optional metadata propagated from parser.

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`metadata`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#metadata)

***

### path?

> `optional` **path?**: `string`

Defined in: [importer/src/merger.ts:21](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/merger.ts#L21)

Full path. Two files can have the same name.

***

### source

> **source**: `string`

Defined in: [importer/src/merger.ts:19](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/merger.ts#L19)

File name for comments and warnings.

***

### targetBlock

> **targetBlock**: `string`

Defined in: [importer/src/confidence.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/importer/src/confidence.ts#L14)

#### Inherited from

[`ScoredSection`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md).[`targetBlock`](https://getpromptscript.dev/api-reference/importer/src/interfaces/ScoredSection/index.md#targetblock)