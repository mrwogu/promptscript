# RetiredOutputFile

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RetiredOutputFile

Defined in: [core/src/output-plan.ts:5](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L5)

A file which an earlier release wrote in place of an artifact.

## Properties

### content

> **content**: `string`

Defined in: [core/src/output-plan.ts:9](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L9)

What that release would write now. A file with other content is not ours to remove.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:7](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L7)

Relative path.