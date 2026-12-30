# OutputPlanCollision

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputPlanCollision

Defined in: [core/src/output-plan.ts:104](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L104)

Collision observed while constructing an output plan.

## Properties

### existingOwner

> **existingOwner**: `string`

Defined in: [core/src/output-plan.ts:108](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L108)

Owner of the already selected artifact.

***

### existingRole

> **existingRole**: [`OutputPlanArtifactRole`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanArtifactRole/index.md)

Defined in: [core/src/output-plan.ts:112](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L112)

Role of the already selected artifact.

***

### identical

> **identical**: `boolean`

Defined in: [core/src/output-plan.ts:118](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L118)

Whether write semantics are identical.

***

### incomingOwner

> **incomingOwner**: `string`

Defined in: [core/src/output-plan.ts:110](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L110)

Owner of the incoming artifact.

***

### incomingRole

> **incomingRole**: [`OutputPlanArtifactRole`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanArtifactRole/index.md)

Defined in: [core/src/output-plan.ts:114](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L114)

Role of the incoming artifact.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:106](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L106)

Normalized colliding path.

***

### resolution

> **resolution**: [`OutputPlanCollisionResolution`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OutputPlanCollisionResolution/index.md)

Defined in: [core/src/output-plan.ts:120](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L120)

Deterministic resolution applied by the planner.

***

### usedOwner?

> `optional` **usedOwner?**: `string`

Defined in: [core/src/output-plan.ts:116](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L116)

Owner of the file which is in the plan at the end, it can be a third one.