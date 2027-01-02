# ValidationMessage

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidationMessage

Defined in: [validator/src/types.ts:23](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L23)

A validation message produced by a rule.

## Properties

### location?

> `optional` **location?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [validator/src/types.ts:33](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L33)

Source location where the issue was found

***

### message

> **message**: `string`

Defined in: [validator/src/types.ts:31](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L31)

Human-readable message

***

### ruleId

> **ruleId**: `string`

Defined in: [validator/src/types.ts:25](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L25)

Rule identifier (e.g., "PS001")

***

### ruleName

> **ruleName**: `string`

Defined in: [validator/src/types.ts:27](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L27)

Rule name (e.g., "required-meta-id")

***

### severity

> **severity**: [`Severity`](https://getpromptscript.dev/api-reference/validator/src/type-aliases/Severity/index.md)

Defined in: [validator/src/types.ts:29](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L29)

Message severity

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [validator/src/types.ts:35](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L35)

Suggested fix