# TypeExpression

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TypeExpression

Defined in: [core/src/types/ast.ts:488](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L488)

Type expression for parameter definitions.

## Extends

- [`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md)

## Properties

### constraints?

> `optional` **constraints?**: `object`

Defined in: [core/src/types/ast.ts:495](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L495)

Constraints

#### max?

> `optional` **max?**: `number`

#### min?

> `optional` **min?**: `number`

#### options?

> `optional` **options?**: [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

***

### kind

> **kind**: `"string"` \| `"number"` \| `"boolean"` \| `"range"` \| `"enum"` \| `"list"`

Defined in: [core/src/types/ast.ts:491](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L491)

Type kind

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### params?

> `optional` **params?**: [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

Defined in: [core/src/types/ast.ts:493](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L493)

Type parameters

***

### type

> `readonly` **type**: `"TypeExpression"`

Defined in: [core/src/types/ast.ts:489](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L489)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)