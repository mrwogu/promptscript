# plainName()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: plainName()

> **plainName**(`text`): `string` \| `undefined`

Defined in: [core/src/utils/shown-value.ts:32](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/utils/shown-value.ts#L32)

The text when it reads like the name of a model or a tool, for example `claude-opus-4-1` or
`mcp__github__get_*`. Otherwise nothing, and the message leaves it out.

## Parameters

### text

`string`

## Returns

`string` \| `undefined`