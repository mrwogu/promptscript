# PolicySubject

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PolicySubject

Defined in: [core/src/types/policy.ts:289](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L289)

A prompt as prompt policies see it, built from source or from a release bundle.

## Properties

### governance

> **governance**: [`GovernanceMeta`](https://getpromptscript.dev/api-reference/core/src/interfaces/GovernanceMeta/index.md)

Defined in: [core/src/types/policy.ts:293](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L293)

Effective governance

***

### id

> **id**: `string`

Defined in: [core/src/types/policy.ts:291](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L291)

Prompt id, `<@meta.id>/<key>`

***

### inputs

> **inputs**: `Record`\<`string`, \{ `options?`: `string`[]; `type`: [`PromptScalarType`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PromptScalarType/index.md); \}\>

Defined in: [core/src/types/policy.ts:297](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L297)

Inputs by name

***

### loc?

> `optional` **loc?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/policy.ts:301](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L301)

The entry, or the bundle file

***

### model?

> `optional` **model?**: `object`

Defined in: [core/src/types/policy.ts:295](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L295)

Model reference and the catalog profile it resolved to

#### profile?

> `optional` **profile?**: `string`

#### ref

> **ref**: `string`

***

### texts

> **texts**: `object`[]

Defined in: [core/src/types/policy.ts:299](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/policy.ts#L299)

Message texts the content checks scan

#### content

> **content**: `string`

#### role

> **role**: `"system"` \| `"user"`