# PromptExtraction

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PromptExtraction

Defined in: [core/src/prompt-definitions.ts:33](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/prompt-definitions.ts#L33)

Result of reading every `@prompts` entry of a program.

## Properties

### issues

> **issues**: [`PromptExtractionIssue`](https://getpromptscript.dev/api-reference/core/src/interfaces/PromptExtractionIssue/index.md)[]

Defined in: [core/src/prompt-definitions.ts:37](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/prompt-definitions.ts#L37)

Everything wrong with the entries

***

### prompts

> **prompts**: [`PromptDefinition`](https://getpromptscript.dev/api-reference/core/src/interfaces/PromptDefinition/index.md)[]

Defined in: [core/src/prompt-definitions.ts:35](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/prompt-definitions.ts#L35)

Entries with a usable key. Invalid parts are left out, see `issues`.