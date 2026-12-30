# ModelsConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModelsConfig

Defined in: [core/src/types/models.ts:135](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L135)

Model catalog configuration (`models` in promptscript.yaml).

## Properties

### profiles?

> `optional` **profiles?**: `Record`\<`string`, [`ModelProfileInput`](https://getpromptscript.dev/api-reference/core/src/interfaces/ModelProfileInput/index.md)\>

Defined in: [core/src/types/models.ts:147](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L147)

Custom model profiles, or overrides of built-in profiles, keyed by profile id.

***

### supported?

> `optional` **supported?**: `string`[]

Defined in: [core/src/types/models.ts:142](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/models.ts#L142)

Model set the instructions are written and tested for.
Entries are profile ids, aliases, or provider model identifiers.
Validation reports agents and skills pinned outside this set.

#### Example

```ts
['claude-opus-5-5', 'gpt-6-sol']
```