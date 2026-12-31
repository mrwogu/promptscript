# describeOverlongOutputs()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeOverlongOutputs()

> **describeOverlongOutputs**(`__namedParameters`): `object`[]

Defined in: [core/src/output-plan.ts:439](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L439)

What `PS4002` says about each file which is longer than the tool of a target reads.
Call it with the final content, because a marker counts too.

## Parameters

### \_\_namedParameters

`Pick`\<[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md), `"files"` \| `"readLimits"`\>

## Returns

`object`[]