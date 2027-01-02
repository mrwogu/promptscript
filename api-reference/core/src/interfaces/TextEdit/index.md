# TextEdit

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TextEdit

Defined in: [core/src/types/source.ts:58](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L58)

A replaced range: `length` characters at `at` of the new text stand for
`sourceLength` characters of the source text.

## Properties

### at

> `readonly` **at**: `number`

Defined in: [core/src/types/source.ts:59](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L59)

***

### length

> `readonly` **length**: `number`

Defined in: [core/src/types/source.ts:60](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L60)

***

### loc?

> `readonly` `optional` **loc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/source.ts:63](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L63)

Where the new text is written, when that is not where the replaced range is.

***

### sourceLength

> `readonly` **sourceLength**: `number`

Defined in: [core/src/types/source.ts:61](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L61)

***

### value?

> `readonly` `optional` **value?**: [`TextPart`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextPart/index.md)

Defined in: [core/src/types/source.ts:68](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/source.ts#L68)

The new text as a part of its own, when it was itself made of other parts. A position in it
is traced through that part, in place of `loc`.