# RuleContext

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RuleContext

Defined in: [validator/src/types.ts:57](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L57)

Context provided to validation rules.

## Properties

### ast

> **ast**: [`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Defined in: [validator/src/types.ts:59](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L59)

The AST being validated

***

### canonicalAst?

> `optional` **canonicalAst?**: [`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md)

Defined in: [validator/src/types.ts:68](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L68)

Immutable canonical AST for rules that need ordered entries or provenance.

The legacy `ast` field remains during the compatibility window so existing
custom rules can migrate independently.

***

### config

> **config**: [`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

Defined in: [validator/src/types.ts:70](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L70)

Validator configuration

***

### origins?

> `optional` **origins?**: [`OriginRecord`](https://getpromptscript.dev/api-reference/core/src/classes/OriginRecord/index.md)

Defined in: [validator/src/types.ts:61](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L61)

Where each file of the AST comes from, as the resolver recorded it

***

### report

> **report**: (`msg`) => `void`

Defined in: [validator/src/types.ts:72](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/validator/src/types.ts#L72)

Report a validation issue

#### Parameters

##### msg

`Omit`\<[`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md), `"ruleId"` \| `"ruleName"` \| `"severity"`\> & `object`

#### Returns

`void`