# describeOverlongOutputs()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeOverlongOutputs()

> **describeOverlongOutputs**(`__namedParameters`): `object`[]

Defined in: [core/src/output-plan.ts:435](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L435)

What `PS4002` says about each file which is longer than the tool of a target reads.
Call it with the final content, because a marker counts too.

## Parameters

### \_\_namedParameters

`Pick`\<[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md), `"files"` \| `"readLimits"`\>

## Returns

`object`[]