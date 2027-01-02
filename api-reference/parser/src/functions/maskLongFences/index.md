# maskLongFences()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: maskLongFences()

> **maskLongFences**(`source`): `string`

Defined in: [parser/src/parse.ts:246](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/parse.ts#L246)

Blank out every long fence text block, keeping offsets and line breaks, so a
scanner that only knows `"""` can read the source.

## Parameters

### source

`string`

Source code to mask

## Returns

`string`

Source of the same length in which each long fence is a `"""` block