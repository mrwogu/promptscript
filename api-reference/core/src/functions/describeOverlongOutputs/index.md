# describeOverlongOutputs()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeOverlongOutputs()

> **describeOverlongOutputs**(`__namedParameters`): `object`[]

Defined in: [core/src/output-plan.ts:515](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/output-plan.ts#L515)

What `PS4002` says about each file which is longer than the tool of a target reads,
or was cut by a formatter to fit that limit.
Call it with the final content, because markers, headers, and formatting count too.

## Parameters

### \_\_namedParameters

`Pick`\<[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md), `"files"` \| `"readLimits"`\>

## Returns

`object`[]