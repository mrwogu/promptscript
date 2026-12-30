# EvalDatasetAllow

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: EvalDatasetAllow

Defined in: [core/src/types/eval.ts:34](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/eval.ts#L34)

A dataset scan rule the suite owner expects to fire, with the reason.

## Properties

### reason

> **reason**: `string`

Defined in: [core/src/types/eval.ts:46](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/eval.ts#L46)

Why the content is expected; copied into the report.

#### Min Length

1

#### Max Length

500

***

### rule

> **rule**: `string`

Defined in: [core/src/types/eval.ts:40](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/eval.ts#L40)

Validator rule id whose findings are expected in the dataset.

#### Pattern

^PS\d{3,4}$

#### Example

```ts
"PS005"
```