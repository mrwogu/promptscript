# EditorError

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: EditorError

Defined in: [parser/src/editor.ts:73](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L73)

A syntax error and the part of the source to mark.

## Properties

### code

> `readonly` **code**: `string`

Defined in: [parser/src/editor.ts:75](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L75)

***

### message

> `readonly` **message**: `string`

Defined in: [parser/src/editor.ts:74](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L74)

***

### range

> `readonly` **range**: [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

Defined in: [parser/src/editor.ts:77](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L77)

Empty only in an empty source.