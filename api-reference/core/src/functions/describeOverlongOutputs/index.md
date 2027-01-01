# describeOverlongOutputs()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeOverlongOutputs()

> **describeOverlongOutputs**(`__namedParameters`): `object`[]

Defined in: [core/src/output-plan.ts:515](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L515)

What `PS4002` says about each file which is longer than the tool of a target reads,
or was cut by a formatter to fit that limit.
Call it with the final content, because markers, headers, and formatting count too.

## Parameters

### \_\_namedParameters

`Pick`\<[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md), `"files"` \| `"readLimits"`\>

## Returns

`object`[]