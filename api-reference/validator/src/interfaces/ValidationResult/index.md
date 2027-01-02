# ValidationResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidationResult

Defined in: [validator/src/types.ts:48](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L48)

Result of validating an AST.

## Properties

### all

> **all**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [validator/src/types.ts:58](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L58)

All messages combined

***

### errors

> **errors**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [validator/src/types.ts:52](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L52)

All error-level messages

***

### infos

> **infos**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [validator/src/types.ts:56](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L56)

All info-level messages

***

### valid

> **valid**: `boolean`

Defined in: [validator/src/types.ts:50](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L50)

True if no errors were found

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [validator/src/types.ts:54](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/validator/src/types.ts#L54)

All warning-level messages