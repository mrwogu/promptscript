# ValidateErrorV1

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidateErrorV1

Defined in: [core/src/types/validate-report.ts:26](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L26)

One error of `prs validate`.

## Properties

### cause?

> `optional` **cause?**: `string`

Defined in: [core/src/types/validate-report.ts:39](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L39)

Code of the underlying error, when the error wraps another one. It is often the same as
`code`, because the outer error keeps the code. A parse error is different: it reaches
the report as `PS2000` with `cause` set to the parser code, such as `PS1000`.

#### Pattern

^PS[0-9]{3,4}$

***

### code?

> `optional` **code?**: `string`

Defined in: [core/src/types/validate-report.ts:32](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L32)

Error code, such as `PS2000`. Absent when the run stops before the compile with an error
that has no PS code, for example a missing entry file.

#### Pattern

^PS[0-9]{3,4}$

***

### location?

> `optional` **location?**: [`ValidateLocationV1`](https://getpromptscript.dev/api-reference/core/src/interfaces/ValidateLocationV1/index.md)

Defined in: [core/src/types/validate-report.ts:45](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L45)

Where the error is, when the compiler knows

***

### message

> **message**: `string`

Defined in: [core/src/types/validate-report.ts:41](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L41)

Error message

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [core/src/types/validate-report.ts:43](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/validate-report.ts#L43)

Suggested fix, when the validator rule that reported the error has one