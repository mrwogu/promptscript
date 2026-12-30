# describeOverlongOutputs()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeOverlongOutputs()

> **describeOverlongOutputs**(`__namedParameters`): `object`[]

Defined in: [core/src/output-plan.ts:439](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L439)

What `PS4002` says about each file which is longer than the tool of a target reads.
Call it with the final content, because a marker counts too.

## Parameters

### \_\_namedParameters

`Pick`\<[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md), `"files"` \| `"readLimits"`\>

## Returns

`object`[]