# ModelProfileInput

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModelProfileInput

Defined in: [core/src/types/models.ts:52](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L52)

Model profile declared in promptscript.yaml.

A key of `models.profiles` that matches a built-in profile id overrides only
the fields it sets. Any other key adds a new profile, so a team can use a
model before PromptScript ships it in the built-in catalog.

## Example

```ts
models:
  profiles:
    claude-opus-9:
      provider: anthropic
      family: claude-opus
      version: '9'
      displayName: Claude Opus 9
      apiId: claude-opus-9
      releaseDate: '2027-01-15'
```

## Properties

### aliases?

> `optional` **aliases?**: `string`[]

Defined in: [core/src/types/models.ts:67](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L67)

Additional names that resolve to this profile

***

### apiId?

> `optional` **apiId?**: `string`

Defined in: [core/src/types/models.ts:65](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L65)

Provider API model identifier

***

### displayName?

> `optional` **displayName?**: `string`

Defined in: [core/src/types/models.ts:63](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L63)

Human-readable name (e.g. 'Claude Opus 4.5')

***

### family?

> `optional` **family?**: `string`

Defined in: [core/src/types/models.ts:59](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L59)

Family grouping the versions of one model line (e.g. 'claude-opus').
The newest non-retired release of a family backs its floating alias.

***

### pricing?

> `optional` **pricing?**: [`ModelPricing`](https://getpromptscript.dev/api-reference/core/src/interfaces/ModelPricing/index.md)

Defined in: [core/src/types/models.ts:92](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L92)

List price per million tokens, for cost estimates

***

### provider?

> `optional` **provider?**: `string`

Defined in: [core/src/types/models.ts:54](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L54)

Model provider (e.g. 'anthropic', 'openai', 'google', 'xai')

***

### rejectsSampling?

> `optional` **rejectsSampling?**: `boolean`

Defined in: [core/src/types/models.ts:90](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L90)

Whether the provider rejects the sampling parameters `temperature`, `topP`
and `topK`. Validation warns about a prompt that sets one of them.

***

### releaseDate?

> `optional` **releaseDate?**: `string`

Defined in: [core/src/types/models.ts:73](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L73)

Release date in YYYY-MM-DD format

***

### retirementDate?

> `optional` **retirementDate?**: `string`

Defined in: [core/src/types/models.ts:75](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L75)

Date the provider stops (or stopped) serving the model, in YYYY-MM-DD format

***

### status?

> `optional` **status?**: [`ModelStatus`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ModelStatus/index.md)

Defined in: [core/src/types/models.ts:69](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L69)

Lifecycle status

***

### successor?

> `optional` **successor?**: `string`

Defined in: [core/src/types/models.ts:71](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L71)

Profile id of the recommended replacement

***

### targets?

> `optional` **targets?**: `Record`\<`string`, `string`\>

Defined in: [core/src/types/models.ts:85](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L85)

Native model names per target. A target listed here always receives this
name, even when its naming scheme or provider list would not map the model.
Keys are target names, matched case-insensitively. Only targets that write
a native model field use them; validation reports other keys.

#### Example

```ts
targets:
  github: Claude Opus 9 (Preview)
```

***

### version?

> `optional` **version?**: `string`

Defined in: [core/src/types/models.ts:61](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/models.ts#L61)

Version inside the family (e.g. '4.5')