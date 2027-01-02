# FormatterWarning

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FormatterWarning

Defined in: [formatters/src/types.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L14)

## Properties

### code

> **code**: `string`

Defined in: [formatters/src/types.ts:16](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L16)

Stable warning code

***

### location?

> `optional` **location?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [formatters/src/types.ts:24](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L24)

Source location that caused the compatibility warning

***

### message

> **message**: `string`

Defined in: [formatters/src/types.ts:20](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L20)

Actionable compatibility message

***

### ruleName?

> `optional` **ruleName?**: `string`

Defined in: [formatters/src/types.ts:18](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L18)

Rule name reported to compile consumers (defaults per code family)

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [formatters/src/types.ts:22](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/types.ts#L22)

Optional remediation