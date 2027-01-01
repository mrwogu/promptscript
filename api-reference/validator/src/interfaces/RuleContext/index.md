# RuleContext

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RuleContext

Defined in: [validator/src/types.ts:64](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L64)

Context provided to validation rules.

## Properties

### ast

> **ast**: [`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Defined in: [validator/src/types.ts:66](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L66)

The AST being validated

***

### canonicalAst?

> `optional` **canonicalAst?**: [`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md)

Defined in: [validator/src/types.ts:75](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L75)

Immutable canonical AST for rules that need ordered entries or provenance.

The legacy `ast` field remains during the compatibility window so existing
custom rules can migrate independently.

***

### config

> **config**: [`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

Defined in: [validator/src/types.ts:77](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L77)

Validator configuration

***

### origins?

> `optional` **origins?**: [`OriginRecord`](https://getpromptscript.dev/api-reference/core/src/classes/OriginRecord/index.md)

Defined in: [validator/src/types.ts:68](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L68)

Where each file of the AST comes from, as the resolver recorded it

***

### report

> **report**: (`msg`) => `void`

Defined in: [validator/src/types.ts:79](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/validator/src/types.ts#L79)

Report a validation issue

#### Parameters

##### msg

`Omit`\<[`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md), `"ruleId"` \| `"ruleName"` \| `"severity"`\> & `object`

#### Returns

`void`