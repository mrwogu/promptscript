# ValidateWarningV1

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidateWarningV1

Defined in: [core/src/types/validate-report.ts:49](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/validate-report.ts#L49)

One warning of `prs validate`. With `--strict` a warning fails the run.

## Properties

### location?

> `optional` **location?**: [`ValidateLocationV1`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidateLocationV1/index.md)

Defined in: [core/src/types/validate-report.ts:60](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/validate-report.ts#L60)

Where the warning is

***

### message

> **message**: `string`

Defined in: [core/src/types/validate-report.ts:56](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/validate-report.ts#L56)

Warning message

***

### ruleId

> **ruleId**: `string`

Defined in: [core/src/types/validate-report.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/validate-report.ts#L54)

Validator rule id

#### Example

```ts
"PS008"
```

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [core/src/types/validate-report.ts:58](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/validate-report.ts#L58)

Suggested fix