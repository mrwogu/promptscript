# plainName()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: plainName()

> **plainName**(`text`): `string` \| `undefined`

Defined in: [core/src/utils/shown-value.ts:32](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/utils/shown-value.ts#L32)

The text when it reads like the name of a model or a tool, for example `claude-opus-4-1` or
`mcp__github__get_*`. Otherwise nothing, and the message leaves it out.

## Parameters

### text

`string`

## Returns

`string` \| `undefined`