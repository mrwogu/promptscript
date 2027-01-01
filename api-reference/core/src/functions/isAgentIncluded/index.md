# isAgentIncluded()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isAgentIncluded()

> **isAgentIncluded**(`name`, `config?`): `boolean`

Defined in: [core/src/target-filters.ts:18](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/target-filters.ts#L18)

Whether `includeAgents` and `excludeAgents` of a target allow the agent. The name can be the
source name (`team.reviewer`) or the native file name (`team-reviewer`).

## Parameters

### name

`string`

### config?

`Pick`\<[`TargetConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/TargetConfig/index.md), `"includeAgents"` \| `"excludeAgents"`\>

## Returns

`boolean`