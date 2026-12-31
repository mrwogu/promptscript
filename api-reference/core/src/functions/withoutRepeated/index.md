# withoutRepeated()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: withoutRepeated()

> **withoutRepeated**\<`T`\>(`messages`): `T`[]

Defined in: [core/src/repeated-messages.ts:15](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/repeated-messages.ts#L15)

The messages without a second one of the same rule, text and place. Two
targets give the same warning when they write the same file, such as claude
and grok.

## Type Parameters

### T

`T` *extends* [`LocatedMessage`](https://getpromptscript.dev/api-reference/core/src/interfaces/LocatedMessage/index.md)

## Parameters

### messages

readonly `T`[]

## Returns

`T`[]