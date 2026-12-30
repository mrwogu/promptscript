# PromptExtractionIssue

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PromptExtractionIssue

Defined in: [core/src/prompt-definitions.ts:21](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/prompt-definitions.ts#L21)

One problem found while reading a `@prompts` entry.

## Properties

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/prompt-definitions.ts:29](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/prompt-definitions.ts#L29)

Location of the entry

***

### message

> **message**: `string`

Defined in: [core/src/prompt-definitions.ts:25](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/prompt-definitions.ts#L25)

Actionable message that names the entry

***

### prompt

> **prompt**: `string`

Defined in: [core/src/prompt-definitions.ts:23](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/prompt-definitions.ts#L23)

Entry key as authored

***

### suggestion

> **suggestion**: `string`

Defined in: [core/src/prompt-definitions.ts:27](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/prompt-definitions.ts#L27)

How to fix it