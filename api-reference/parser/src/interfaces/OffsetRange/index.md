# OffsetRange

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OffsetRange

Defined in: [parser/src/ranges.ts:9](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/ranges.ts#L9)

A part of the source. Both ends are 0-based offsets in UTF-16 code units, as the index of a
JavaScript string, and `end` is not included. They count a byte order mark and each character
of a CRLF.

## Extended by

- [`ImportPlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/ImportPlace/index.md)
- [`NamePlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/NamePlace/index.md)
- [`EditorToken`](https://getpromptscript.dev/api-reference/parser/src/interfaces/EditorToken/index.md)

## Properties

### end

> `readonly` **end**: `number`

Defined in: [parser/src/ranges.ts:11](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/ranges.ts#L11)

***

### start

> `readonly` **start**: `number`

Defined in: [parser/src/ranges.ts:10](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/ranges.ts#L10)