# ComposedPhase

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ComposedPhase

Defined in: [core/src/types/ast.ts:819](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L819)

Metadata about a composed phase in a skill.
Set by the resolver during skill composition — not user-authored.

## Properties

### alias?

> `optional` **alias?**: `string`

Defined in: [core/src/types/ast.ts:829](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L829)

Alias if

#### Use

... as alias was used

***

### composedBlocks

> **composedBlocks**: `string`[]

Defined in: [core/src/types/ast.ts:843](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L843)

Which context blocks were composed from this phase

***

### definitionLoc?

> `optional` **definitionLoc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:827](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L827)

Source location of the composed child skill definition.

***

### hasTargetLists?

> `optional` **hasTargetLists?**: `boolean`

Defined in: [core/src/types/ast.ts:833](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L833)

Whether the phase or the file which uses it has a syntax version with `onlyFor`

***

### inputs?

> `optional` **inputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:839](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L839)

Extracted inputs contract (if defined)

***

### loc?

> `optional` **loc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:825](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L825)

Source location of the parent `@use` declaration.

***

### name

> **name**: `string`

Defined in: [core/src/types/ast.ts:821](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L821)

Phase name (alias or skill name)

***

### onlyFor?

> `optional` **onlyFor?**: `string`[]

Defined in: [core/src/types/ast.ts:831](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L831)

The `onlyFor` list of the phase, which the skill must have too

***

### outputs?

> `optional` **outputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:841](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L841)

Extracted outputs contract (if defined)

***

### phases?

> `optional` **phases?**: `ComposedPhase`[]

Defined in: [core/src/types/ast.ts:835](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L835)

The phases of the phase itself which have an `onlyFor` list, or a phase with one

***

### provenance?

> `optional` **provenance?**: [`ProvenanceTrace`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceTrace/index.md)

Defined in: [core/src/types/ast.ts:837](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L837)

Provenance trace resolved from the child skill.

***

### source

> **source**: `string`

Defined in: [core/src/types/ast.ts:823](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L823)

Source file path