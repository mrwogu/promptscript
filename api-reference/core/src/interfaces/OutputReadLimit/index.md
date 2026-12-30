# OutputReadLimit

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputReadLimit

Defined in: [core/src/output-plan.ts:122](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L122)

How much of a file in the plan the tool of one target reads.

## Properties

### maxBytes

> **maxBytes**: `number`

Defined in: [core/src/output-plan.ts:128](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L128)

How many bytes the tool reads.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:124](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L124)

Normalized path.

***

### target

> **target**: `string`

Defined in: [core/src/output-plan.ts:126](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L126)

Target whose tool has the limit.