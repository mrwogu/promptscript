# TextPart

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TextPart

Defined in: [core/src/types/source.ts:34](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L34)

One source of a joined text.

## Properties

### copies?

> `readonly` `optional` **copies?**: readonly [`TextCopy`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextCopy/index.md)[]

Defined in: [core/src/types/source.ts:42](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L42)

The ranges of the text which repeat a value held elsewhere.

***

### from?

> `readonly` `optional` **from?**: `object`

Defined in: [core/src/types/source.ts:40](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L40)

Set when `text` was made by replacing ranges of another part.

#### edits

> `readonly` **edits**: readonly [`TextEdit`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextEdit/index.md)[]

#### part

> `readonly` **part**: `TextPart`

***

### loc

> `readonly` **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/source.ts:36](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L36)

***

### reshaped?

> `readonly` `optional` **reshaped?**: `boolean`

Defined in: [core/src/types/source.ts:38](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L38)

Set when the lines of the text are not lines of the file.

***

### text

> `readonly` **text**: `string`

Defined in: [core/src/types/source.ts:35](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/source.ts#L35)