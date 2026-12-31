# ComposedPhase

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ComposedPhase

Defined in: [core/src/types/ast.ts:819](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L819)

Metadata about a composed phase in a skill.
Set by the resolver during skill composition — not user-authored.

## Properties

### alias?

> `optional` **alias?**: `string`

Defined in: [core/src/types/ast.ts:829](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L829)

Alias if

#### Use

... as alias was used

***

### composedBlocks

> **composedBlocks**: `string`[]

Defined in: [core/src/types/ast.ts:837](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L837)

Which context blocks were composed from this phase

***

### definitionLoc?

> `optional` **definitionLoc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:827](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L827)

Source location of the composed child skill definition.

***

### inputs?

> `optional` **inputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:833](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L833)

Extracted inputs contract (if defined)

***

### loc?

> `optional` **loc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:825](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L825)

Source location of the parent `@use` declaration.

***

### name

> **name**: `string`

Defined in: [core/src/types/ast.ts:821](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L821)

Phase name (alias or skill name)

***

### outputs?

> `optional` **outputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:835](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L835)

Extracted outputs contract (if defined)

***

### provenance?

> `optional` **provenance?**: [`ProvenanceTrace`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceTrace/index.md)

Defined in: [core/src/types/ast.ts:831](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L831)

Provenance trace resolved from the child skill.

***

### source

> **source**: `string`

Defined in: [core/src/types/ast.ts:823](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L823)

Source file path