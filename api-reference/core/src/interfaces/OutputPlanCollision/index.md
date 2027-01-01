# OutputPlanCollision

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputPlanCollision

Defined in: [core/src/output-plan.ts:110](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L110)

Collision observed while constructing an output plan.

## Properties

### existingOwner

> **existingOwner**: `string`

Defined in: [core/src/output-plan.ts:114](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L114)

Owner of the already selected artifact.

***

### existingRole

> **existingRole**: [`OutputPlanArtifactRole`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanArtifactRole/index.md)

Defined in: [core/src/output-plan.ts:118](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L118)

Role of the already selected artifact.

***

### identical

> **identical**: `boolean`

Defined in: [core/src/output-plan.ts:124](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L124)

Whether write semantics are identical.

***

### incomingOwner

> **incomingOwner**: `string`

Defined in: [core/src/output-plan.ts:116](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L116)

Owner of the incoming artifact.

***

### incomingRole

> **incomingRole**: [`OutputPlanArtifactRole`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanArtifactRole/index.md)

Defined in: [core/src/output-plan.ts:120](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L120)

Role of the incoming artifact.

***

### lossless?

> `optional` **lossless?**: `boolean`

Defined in: [core/src/output-plan.ts:126](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L126)

The file which is not written only repeats the main file of its target.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:112](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L112)

Normalized colliding path.

***

### resolution

> **resolution**: [`OutputPlanCollisionResolution`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanCollisionResolution/index.md)

Defined in: [core/src/output-plan.ts:128](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L128)

Deterministic resolution applied by the planner.

***

### usedOwner?

> `optional` **usedOwner?**: `string`

Defined in: [core/src/output-plan.ts:122](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L122)

Owner of the file which is in the plan at the end, it can be a third one.