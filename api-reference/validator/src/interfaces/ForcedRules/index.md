# ForcedRules

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ForcedRules

Defined in: [validator/src/types.ts:117](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L117)

What a release sets, apart from what the project has written.

## Properties

### excludes?

> `optional` **excludes?**: [`ValidationExclude`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidationExclude/index.md)[]

Defined in: [validator/src/types.ts:124](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L124)

The excludes of the project. In a release they do not cover the text of prompts, but still
the files next to a `SKILL.md`, which no bundle has.

***

### names

> **names**: readonly `string`[]

Defined in: [validator/src/types.ts:119](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L119)

Names of the rules which are errors only because of the release