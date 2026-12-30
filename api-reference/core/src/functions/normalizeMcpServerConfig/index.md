# normalizeMcpServerConfig()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: normalizeMcpServerConfig()

> **normalizeMcpServerConfig**(`config`): `Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [core/src/mcp-server.ts:96](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/mcp-server.ts#L96)

Put the server config of an agent under the names of `@mcpServers`: `type`
is `transport`, `command` with `args` is one list and `tools` is
`enabledTools`.

## Parameters

### config

`Readonly`\<`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>\>

## Returns

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>