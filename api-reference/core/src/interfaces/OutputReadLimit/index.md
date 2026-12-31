# OutputReadLimit

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputReadLimit

Defined in: [core/src/output-plan.ts:124](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L124)

How much of a file in the plan the tool of one target reads.

## Properties

### maxBytes

> **maxBytes**: `number`

Defined in: [core/src/output-plan.ts:130](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L130)

How many bytes the tool reads.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:126](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L126)

Normalized path.

***

### target

> **target**: `string`

Defined in: [core/src/output-plan.ts:128](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/output-plan.ts#L128)

Target whose tool has the limit.