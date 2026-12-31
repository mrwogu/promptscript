# ModelTargetScheme

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ModelTargetScheme

Defined in: [core/src/model-catalog.ts:516](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L516)

How an agent target names models in its native `model` field.

Names missing from the catalog are written unchanged on every target:
tools accept names no catalog can list, such as gateway model ids,
`custom:` BYOK models, or Claude Code's `opusplan`.

## Properties

### keepsFloatingAliases

> `readonly` **keepsFloatingAliases**: `boolean`

Defined in: [core/src/model-catalog.ts:525](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L525)

Write floating aliases (opus, sonnet, haiku, fable) as-is instead of resolving them

***

### naming

> `readonly` **naming**: `"id"` \| `"displayName"` \| `"apiId"`

Defined in: [core/src/model-catalog.ts:523](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L523)

Profile field written for a resolved model: the display name, the API id
(a dated snapshot for older releases), or the dateless profile id

***

### nativeValues?

> `readonly` `optional` **nativeValues?**: `Readonly`\<`Record`\<`string`, `string`\>\>

Defined in: [core/src/model-catalog.ts:529](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L529)

Native spellings of values that are not catalog models, keyed by lower-case name

***

### providers?

> `readonly` `optional` **providers?**: readonly `string`[]

Defined in: [core/src/model-catalog.ts:518](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L518)

Providers whose models the target runs; every provider when omitted

***

### writesInherit

> `readonly` **writesInherit**: `boolean`

Defined in: [core/src/model-catalog.ts:527](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/model-catalog.ts#L527)

Write `inherit`; otherwise the field is omitted