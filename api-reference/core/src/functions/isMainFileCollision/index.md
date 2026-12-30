# isMainFileCollision()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isMainFileCollision()

> **isMainFileCollision**(`collision`): `boolean`

Defined in: [core/src/output-plan.ts:380](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L380)

Whether two targets write their main file to one path with different content. Then the
file of one target is not written.

## Parameters

### collision

[`OutputPlanCollision`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanCollision/index.md)

## Returns

`boolean`