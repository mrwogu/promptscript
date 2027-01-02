# mergeToolLists()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: mergeToolLists()

> **mergeToolLists**(`config`): `Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [core/src/mcp-server.ts:61](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/mcp-server.ts#L61)

One `enabledTools` and one `disabledTools` list for the names which a server
config can use, and `disabled` for `enabled: false`. Several allow lists keep
what all of them have, and deny lists add up, so the result never grants more
than the config.

## Parameters

### config

`Readonly`\<`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>\>

## Returns

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>