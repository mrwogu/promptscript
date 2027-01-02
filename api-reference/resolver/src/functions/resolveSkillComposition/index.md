# resolveSkillComposition()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: resolveSkillComposition()

> **resolveSkillComposition**(`ast`, `options`): `Promise`\<[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)\>

Defined in: [resolver/src/skill-composition.ts:112](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L112)

Resolve inline `@use` declarations inside `@skills` blocks.

For each inline `@use`, the referenced sub-skill is loaded through the
full resolver pipeline, its skill definition and context blocks are
extracted, and the result is flattened into the parent skill as a
numbered phase section.

## Parameters

### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Program AST that may contain

### options

[`CompositionOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/CompositionOptions/index.md)

Composition resolution options

## Returns

`Promise`\<[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)\>

Updated AST with inline uses resolved and consumed

## Skills

blocks with inlineUses