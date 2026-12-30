# OutputReadLimit

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputReadLimit

Defined in: [core/src/output-plan.ts:124](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L124)

How much of a file in the plan the tool of one target reads.

## Properties

### maxBytes

> **maxBytes**: `number`

Defined in: [core/src/output-plan.ts:130](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L130)

How many bytes the tool reads.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:126](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L126)

Normalized path.

***

### target

> **target**: `string`

Defined in: [core/src/output-plan.ts:128](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L128)

Target whose tool has the limit.