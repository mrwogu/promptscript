# normalizeMcpServerConfig()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: normalizeMcpServerConfig()

> **normalizeMcpServerConfig**(`config`): `Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [core/src/mcp-server.ts:96](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/mcp-server.ts#L96)

Put the server config of an agent under the names of `@mcpServers`: `type`
is `transport`, `command` with `args` is one list and `tools` is
`enabledTools`.

## Parameters

### config

`Readonly`\<`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>\>

## Returns

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>