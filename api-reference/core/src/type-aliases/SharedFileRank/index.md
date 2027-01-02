# SharedFileRank

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: SharedFileRank

> **SharedFileRank** = `1` \| `2` \| `3` \| `4`

Defined in: [core/src/output-plan.ts:69](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/output-plan.ts#L69)

How much of the source the main file of a target holds, when targets with different
content share one path. The lower number wins.

- 1: the whole content in a layout of its own
- 2: the usual file, the default
- 3: only a part of the content
- 4: a file which was cut because the tool reads no more, so its text can end anywhere