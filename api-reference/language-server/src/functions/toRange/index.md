# toRange()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: toRange()

> **toRange**(`location`, `lines`): `Range`

Defined in: [language-server/src/range.ts:17](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/range.ts#L17)

The only place which turns a parser location into an LSP range. The parser gives no
end position yet, so the range covers the word which starts at the location.

## Parameters

### location

[`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md) \| `undefined`

### lines

readonly `string`[]

## Returns

`Range`