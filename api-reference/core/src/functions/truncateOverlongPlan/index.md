# truncateOverlongPlan()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: truncateOverlongPlan()

> **truncateOverlongPlan**(`plan`): [`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md)

Defined in: [core/src/output-plan.ts:487](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/output-plan.ts#L487)

Cut any winning file marked `truncateToMaxBytes` whose UTF-8 byte length
exceeds `maxBytes`, recording the uncut byte count in `truncatedFromBytes`.
Returns the original plan when nothing needs cutting.

## Parameters

### plan

[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md)

## Returns

[`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md)