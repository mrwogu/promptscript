# getAgentFieldStatus()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getAgentFieldStatus()

> **getAgentFieldStatus**(`target`, `field`): [`AgentFieldStatus`](https://getpromptscript.dev/api-reference/core/src/type-aliases/AgentFieldStatus/index.md)

Defined in: [core/src/agent-capabilities.ts:131](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/agent-capabilities.ts#L131)

Return the capability status of one canonical agent field on a target.

Targets without native agent output report `not-supported` for every field.

## Parameters

### target

[`KnownTarget`](https://getpromptscript.dev/api-reference/core/src/type-aliases/KnownTarget/index.md)

### field

`"skills"` \| `"handoffs"` \| `"description"` \| `"content"` \| `"model"` \| `"specModel"` \| `"permissionMode"` \| `"memory"` \| `"reasoningEffort"` \| `"specReasoningEffort"` \| `"sandboxMode"` \| `"tools"` \| `"disallowedTools"` \| `"mcpServers"` \| `"isolation"` \| `"nicknameCandidates"` \| `"maxTurns"` \| `"background"`

## Returns

[`AgentFieldStatus`](https://getpromptscript.dev/api-reference/core/src/type-aliases/AgentFieldStatus/index.md)