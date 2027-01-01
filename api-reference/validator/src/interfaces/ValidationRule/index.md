# ValidationRule

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ValidationRule

Defined in: [validator/src/types.ts:87](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L87)

A validation rule definition.

## Properties

### defaultSeverity

> **defaultSeverity**: [`Severity`](https://getpromptscript.dev/api-reference/validator/src/type-aliases/Severity/index.md)

Defined in: [validator/src/types.ts:95](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L95)

Default severity level

***

### description

> **description**: `string`

Defined in: [validator/src/types.ts:93](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L93)

Rule description

***

### id

> **id**: `string`

Defined in: [validator/src/types.ts:89](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L89)

Unique rule identifier (e.g., "PS001")

***

### name

> **name**: `string`

Defined in: [validator/src/types.ts:91](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L91)

Rule name (e.g., "required-meta-id")

***

### validate

> **validate**: (`ctx`) => `void`

Defined in: [validator/src/types.ts:97](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L97)

Validation function

#### Parameters

##### ctx

[`RuleContext`](https://getpromptscript.dev/api-reference/validator/src/interfaces/RuleContext/index.md)

#### Returns

`void`