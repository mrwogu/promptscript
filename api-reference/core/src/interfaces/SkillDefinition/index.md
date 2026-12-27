# SkillDefinition

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SkillDefinition

Defined in: [core/src/types/ast.ts:773](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L773)

Typed representation of a skill in the

## Skills

block.

Currently skills are stored as Record<string, Value> in ObjectContent.
This interface provides typed access for skill-specific properties.

## Properties

### agent?

> `optional` **agent?**: `string`

Defined in: [core/src/types/ast.ts:791](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L791)

Agent to use

***

### allowedTools?

> `optional` **allowedTools?**: `string`[]

Defined in: [core/src/types/ast.ts:785](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L785)

Allowed tools

***

### composedFrom?

> `optional` **composedFrom?**: [`ComposedPhase`](https://getpromptscript.dev/api-reference/core/src/interfaces/ComposedPhase/index.md)[]

Defined in: [core/src/types/ast.ts:803](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L803)

Metadata about composed phases (set by resolver, not by user)

***

### content?

> `optional` **content?**: `string` \| [`TextContent`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextContent/index.md)

Defined in: [core/src/types/ast.ts:777](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L777)

Skill content/instructions

***

### context?

> `optional` **context?**: `string`

Defined in: [core/src/types/ast.ts:789](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L789)

Context mode

***

### description

> **description**: `string`

Defined in: [core/src/types/ast.ts:775](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L775)

Skill description (required)

***

### disableModelInvocation?

> `optional` **disableModelInvocation?**: `boolean`

Defined in: [core/src/types/ast.ts:787](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L787)

Disable model invocation

***

### examples?

> `optional` **examples?**: `Record`\<`string`, [`ExampleDefinition`](https://getpromptscript.dev/api-reference/core/src/interfaces/ExampleDefinition/index.md)\>

Defined in: [core/src/types/ast.ts:799](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L799)

Structured examples for few-shot prompting

***

### inputs?

> `optional` **inputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:795](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L795)

Runtime inputs the skill expects

***

### outputs?

> `optional` **outputs?**: `Record`\<`string`, [`SkillContractField`](https://getpromptscript.dev/api-reference/core/src/interfaces/SkillContractField/index.md)\>

Defined in: [core/src/types/ast.ts:797](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L797)

Outputs the skill produces

***

### params?

> `optional` **params?**: [`ParamDefinition`](https://getpromptscript.dev/api-reference/core/src/interfaces/ParamDefinition/index.md)[]

Defined in: [core/src/types/ast.ts:779](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L779)

Template parameters for parameterization

***

### references?

> `optional` **references?**: `string`[]

Defined in: [core/src/types/ast.ts:801](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L801)

Reference files attached to skill context (paths resolved by resolver)

***

### requires?

> `optional` **requires?**: `string`[]

Defined in: [core/src/types/ast.ts:793](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L793)

Skills that must exist for this skill to work

***

### trigger?

> `optional` **trigger?**: `string`

Defined in: [core/src/types/ast.ts:781](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L781)

Trigger phrases

***

### userInvocable?

> `optional` **userInvocable?**: `boolean`

Defined in: [core/src/types/ast.ts:783](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L783)

Whether user can invoke directly