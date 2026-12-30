# ModelProfile

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModelProfile

Defined in: [core/src/types/models.ts:98](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L98)

A model profile in the resolved catalog.

## Properties

### aliases

> `readonly` **aliases**: readonly `string`[]

Defined in: [core/src/types/models.ts:112](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L112)

Additional names that resolve to this profile

***

### apiId

> `readonly` **apiId**: `string`

Defined in: [core/src/types/models.ts:110](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L110)

Provider API model identifier, the pinned snapshot when one exists

***

### displayName

> `readonly` **displayName**: `string`

Defined in: [core/src/types/models.ts:108](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L108)

Human-readable name (e.g. 'Claude Opus 5.5')

***

### family

> `readonly` **family**: `string`

Defined in: [core/src/types/models.ts:104](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L104)

Family grouping the versions of one model line (e.g. 'claude-opus')

***

### id

> `readonly` **id**: `string`

Defined in: [core/src/types/models.ts:100](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L100)

Profile id, the provider's canonical model name (e.g. 'claude-opus-5-5')

***

### pricing?

> `readonly` `optional` **pricing?**: [`ModelPricing`](https://getpromptscript.dev/api-reference/core/src/interfaces/ModelPricing/index.md)

Defined in: [core/src/types/models.ts:129](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L129)

List price per million tokens, absent when unknown

***

### provider

> `readonly` **provider**: `string`

Defined in: [core/src/types/models.ts:102](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L102)

Model provider (e.g. 'anthropic', 'openai', 'google', 'xai')

***

### rejectsSampling?

> `readonly` `optional` **rejectsSampling?**: `boolean`

Defined in: [core/src/types/models.ts:127](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L127)

Whether the provider rejects the sampling parameters `temperature`, `topP`
and `topK`. Validation warns about a prompt that sets one of them.

***

### releaseDate?

> `readonly` `optional` **releaseDate?**: `string`

Defined in: [core/src/types/models.ts:118](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L118)

Release date in YYYY-MM-DD format

***

### retirementDate?

> `readonly` `optional` **retirementDate?**: `string`

Defined in: [core/src/types/models.ts:120](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L120)

Date the provider stops (or stopped) serving the model, in YYYY-MM-DD format

***

### status

> `readonly` **status**: [`ModelStatus`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ModelStatus/index.md)

Defined in: [core/src/types/models.ts:114](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L114)

Lifecycle status

***

### successor?

> `readonly` `optional` **successor?**: `string`

Defined in: [core/src/types/models.ts:116](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L116)

Profile id of the recommended replacement

***

### targets

> `readonly` **targets**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [core/src/types/models.ts:122](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L122)

Native model names per target, overriding the target naming scheme

***

### version

> `readonly` **version**: `string`

Defined in: [core/src/types/models.ts:106](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L106)

Version inside the family (e.g. '5.5')