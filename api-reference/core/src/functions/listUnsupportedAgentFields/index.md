# listUnsupportedAgentFields()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: listUnsupportedAgentFields()

> **listUnsupportedAgentFields**(`target`, `fields`): (`"skills"` \| `"handoffs"` \| `"description"` \| `"content"` \| `"model"` \| `"specModel"` \| `"permissionMode"` \| `"memory"` \| `"reasoningEffort"` \| `"specReasoningEffort"` \| `"sandboxMode"` \| `"tools"` \| `"disallowedTools"` \| `"mcpServers"` \| `"isolation"` \| `"nicknameCandidates"` \| `"maxTurns"` \| `"background"`)[]

Defined in: [core/src/agent-capabilities.ts:174](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/agent-capabilities.ts#L174)

List canonical fields a target cannot represent.

Non-canonical authored fields are always unsupported; callers detect them
by checking membership in [CANONICAL\_AGENT\_FIELDS](https://getpromptscript.dev/api-reference/core/src/variables/CANONICAL_AGENT_FIELDS/index.md) first.

## Parameters

### target

[`KnownTarget`](https://getpromptscript.dev/api-reference/core/src/type-aliases/KnownTarget/index.md)

### fields

readonly `string`[]

## Returns

(`"skills"` \| `"handoffs"` \| `"description"` \| `"content"` \| `"model"` \| `"specModel"` \| `"permissionMode"` \| `"memory"` \| `"reasoningEffort"` \| `"specReasoningEffort"` \| `"sandboxMode"` \| `"tools"` \| `"disallowedTools"` \| `"mcpServers"` \| `"isolation"` \| `"nicknameCandidates"` \| `"maxTurns"` \| `"background"`)[]