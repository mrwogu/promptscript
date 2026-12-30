# ComposedPhase

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ComposedPhase

Defined in: [core/src/types/ast.ts:810](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L810)

Metadata about a composed phase in a skill.
Set by the resolver during skill composition — not user-authored.

## Properties

### alias?

> `optional` **alias?**: `string`

Defined in: [core/src/types/ast.ts:820](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L820)

Alias if

#### Use

... as alias was used

***

### composedBlocks

> **composedBlocks**: `string`[]

Defined in: [core/src/types/ast.ts:828](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L828)

Which context blocks were composed from this phase

***

### definitionLoc?

> `optional` **definitionLoc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:818](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L818)

Source location of the composed child skill definition.

***

### inputs?

> `optional` **inputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:824](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L824)

Extracted inputs contract (if defined)

***

### loc?

> `optional` **loc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:816](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L816)

Source location of the parent `@use` declaration.

***

### name

> **name**: `string`

Defined in: [core/src/types/ast.ts:812](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L812)

Phase name (alias or skill name)

***

### outputs?

> `optional` **outputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:826](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L826)

Extracted outputs contract (if defined)

***

### provenance?

> `optional` **provenance?**: [`ProvenanceTrace`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceTrace/index.md)

Defined in: [core/src/types/ast.ts:822](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L822)

Provenance trace resolved from the child skill.

***

### source

> **source**: `string`

Defined in: [core/src/types/ast.ts:814](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L814)

Source file path