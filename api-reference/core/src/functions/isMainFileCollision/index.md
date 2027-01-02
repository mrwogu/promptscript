# isMainFileCollision()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isMainFileCollision()

> **isMainFileCollision**(`collision`): `boolean`

Defined in: [core/src/output-plan.ts:400](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/output-plan.ts#L400)

Whether two targets write their main file to one path with different content. Then the
file of one target is not written.

## Parameters

### collision

[`OutputPlanCollision`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanCollision/index.md)

## Returns

`boolean`