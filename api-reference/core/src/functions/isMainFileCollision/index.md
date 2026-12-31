# isMainFileCollision()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isMainFileCollision()

> **isMainFileCollision**(`collision`): `boolean`

Defined in: [core/src/output-plan.ts:384](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L384)

Whether two targets write their main file to one path with different content. Then the
file of one target is not written.

## Parameters

### collision

[`OutputPlanCollision`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanCollision/index.md)

## Returns

`boolean`