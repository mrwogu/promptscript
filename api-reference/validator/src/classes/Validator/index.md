# Validator

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: Validator

Defined in: [validator/src/validator.ts:43](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L43)

AST validator for PromptScript files.

Validates resolved AST for semantic correctness and compliance.

## Example

```typescript
import { Validator } from '@promptscript/validator';

const validator = new Validator({
  requiredGuards: ['compliance'],
  rules: { 'empty-block': 'warning' },
});

const result = validator.validate(ast);
if (!result.valid) {
  for (const err of result.errors) {
    console.error(`${err.ruleId}: ${err.message}`);
  }
}
```

## Constructors

### Constructor

> **new Validator**(`config?`): `Validator`

Defined in: [validator/src/validator.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L54)

Create a new validator instance.

#### Parameters

##### config?

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md) = `{}`

Validator configuration

#### Returns

`Validator`

## Methods

### addRule()

> **addRule**(`rule`): `void`

Defined in: [validator/src/validator.ts:165](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L165)

Add a custom validation rule.

#### Parameters

##### rule

[`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)

The rule to add

#### Returns

`void`

***

### getConfig()

> **getConfig**(): [`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

Defined in: [validator/src/validator.ts:187](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L187)

Get the current configuration.

#### Returns

[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

***

### getRules()

> **getRules**(): [`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)[]

Defined in: [validator/src/validator.ts:194](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L194)

Get all registered rules.

#### Returns

[`ValidationRule`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationRule/index.md)[]

***

### removeRule()

> **removeRule**(`ruleNameOrId`): `boolean`

Defined in: [validator/src/validator.ts:175](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L175)

Remove a validation rule by name or id.

#### Parameters

##### ruleNameOrId

`string`

The rule name or id to remove

#### Returns

`boolean`

True if the rule was found and removed

***

### updateConfig()

> **updateConfig**(`partial`): `void`

Defined in: [validator/src/validator.ts:75](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L75)

Update validator configuration after construction.
Allows the compiler to inject runtime data (registry references, lockfile, etc.)
that becomes available only after resolution.

#### Parameters

##### partial

`Partial`\<[`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)\>

#### Returns

`void`

***

### validate()

> **validate**(`input`, `origins?`): [`ValidationResult`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationResult/index.md)

Defined in: [validator/src/validator.ts:91](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/validator.ts#L91)

Validate an AST.

#### Parameters

##### input

[`ProgramInput`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramInput/index.md)

##### origins?

[`OriginRecord`](https://getpromptscript.dev/api-reference/core/src/classes/OriginRecord/index.md)

Where each file of the AST comes from, which the policies read. Without
  it every path is taken as a virtual one

#### Returns

[`ValidationResult`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationResult/index.md)

Validation result with all messages