# SkillPhaseContent

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SkillPhaseContent

Defined in: [core/src/skill-phase.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/skill-phase.ts#L26)

The resolved content needed to render one composed skill phase.

## Properties

### contextBlocks

> **contextBlocks**: `object`[]

Defined in: [core/src/skill-phase.ts:32](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/skill-phase.ts#L32)

Context blocks in their resolved display order.

#### blockType

> **blockType**: `string`

#### text

> **text**: `string`

***

### name

> **name**: `string`

Defined in: [core/src/skill-phase.ts:30](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/skill-phase.ts#L30)

Phase display name, including any authored alias.

***

### phaseNumber

> **phaseNumber**: `number`

Defined in: [core/src/skill-phase.ts:28](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/skill-phase.ts#L28)

One-based phase position in the composed skill.

***

### skillContent?

> `optional` **skillContent?**: `string`

Defined in: [core/src/skill-phase.ts:34](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/skill-phase.ts#L34)

Instructions appended after the context blocks, when present.