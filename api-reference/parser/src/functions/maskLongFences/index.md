# maskLongFences()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: maskLongFences()

> **maskLongFences**(`source`): `string`

Defined in: [parser/src/parse.ts:214](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/parser/src/parse.ts#L214)

Blank out every long fence text block, keeping offsets and line breaks, so a
scanner that only knows `"""` can read the source.

## Parameters

### source

`string`

Source code to mask

## Returns

`string`

Source of the same length in which each long fence is a `"""` block