# maskLongFences()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: maskLongFences()

> **maskLongFences**(`source`): `string`

Defined in: [parser/src/parse.ts:213](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/parser/src/parse.ts#L213)

Blank out every long fence text block, keeping offsets and line breaks, so a
scanner that only knows `"""` can read the source.

## Parameters

### source

`string`

Source code to mask

## Returns

`string`

Source of the same length in which each long fence is a `"""` block