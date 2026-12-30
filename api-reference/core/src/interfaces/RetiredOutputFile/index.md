# RetiredOutputFile

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RetiredOutputFile

Defined in: [core/src/output-plan.ts:5](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L5)

A file which an earlier release wrote in place of an artifact.

## Properties

### content

> **content**: `string`

Defined in: [core/src/output-plan.ts:9](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L9)

What that release would write now. A file with other content is not ours to remove.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:7](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L7)

Relative path.