# SharedFileRank

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: SharedFileRank

> **SharedFileRank** = `1` \| `2` \| `3` \| `4`

Defined in: [core/src/output-plan.ts:60](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/output-plan.ts#L60)

How much of the source the main file of a target holds, when targets with different
content share one path. The lower number wins.

- 1: the whole content in a layout of its own
- 2: the usual file, the default
- 3: only a part of the content
- 4: a file which was cut because the tool reads no more, so its text can end anywhere