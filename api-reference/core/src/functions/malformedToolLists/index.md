# malformedToolLists()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: malformedToolLists()

> **malformedToolLists**(`config`): `string`[]

Defined in: [core/src/mcp-server.ts:40](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/mcp-server.ts#L40)

The names of the tool lists of a server config which cannot be read. A config
with one allows no tool, because a limit of it is not known.

## Parameters

### config

`Readonly`\<`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>\>

## Returns

`string`[]