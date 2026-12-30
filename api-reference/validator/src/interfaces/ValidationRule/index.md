# ValidationRule

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidationRule

Defined in: [validator/src/types.ts:80](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L80)

A validation rule definition.

## Properties

### defaultSeverity

> **defaultSeverity**: [`Severity`](https://getpromptscript.dev/api-reference/validator/src/type-aliases/Severity/index.md)

Defined in: [validator/src/types.ts:88](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L88)

Default severity level

***

### description

> **description**: `string`

Defined in: [validator/src/types.ts:86](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L86)

Rule description

***

### id

> **id**: `string`

Defined in: [validator/src/types.ts:82](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L82)

Unique rule identifier (e.g., "PS001")

***

### name

> **name**: `string`

Defined in: [validator/src/types.ts:84](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L84)

Rule name (e.g., "required-meta-id")

***

### validate

> **validate**: (`ctx`) => `void`

Defined in: [validator/src/types.ts:90](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/validator/src/types.ts#L90)

Validation function

#### Parameters

##### ctx

[`RuleContext`](https://getpromptscript.dev/api-reference/validator/src/interfaces/RuleContext/index.md)

#### Returns

`void`