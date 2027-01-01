# isMainFileCollision()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isMainFileCollision()

> **isMainFileCollision**(`collision`): `boolean`

Defined in: [core/src/output-plan.ts:400](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L400)

Whether two targets write their main file to one path with different content. Then the
file of one target is not written.

## Parameters

### collision

[`OutputPlanCollision`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanCollision/index.md)

## Returns

`boolean`