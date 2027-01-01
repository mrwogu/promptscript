# OutputReadLimit

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputReadLimit

Defined in: [core/src/output-plan.ts:132](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L132)

How much of a file in the plan the tool of one target reads.

## Properties

### maxBytes

> **maxBytes**: `number`

Defined in: [core/src/output-plan.ts:138](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L138)

How many bytes the tool reads.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:134](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L134)

Normalized path.

***

### target

> **target**: `string`

Defined in: [core/src/output-plan.ts:136](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L136)

Target whose tool has the limit.