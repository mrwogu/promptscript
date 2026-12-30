# ArrayValueNode

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ArrayValueNode

Defined in: [core/src/types/ast.ts:550](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L550)

Canonical array value.

## Extends

- [`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md)

## Properties

### elements

> `readonly` **elements**: readonly [`ArrayElementNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ArrayElementNode/index.md)[]

Defined in: [core/src/types/ast.ts:552](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L552)

***

### loc

> `readonly` **loc**: `object`

Defined in: [core/src/types/ast.ts:504](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L504)

#### column

> `readonly` **column**: `number`

Column number (1-indexed)

#### file

> `readonly` **file**: `string`

File path

#### line

> `readonly` **line**: `number`

Line number (1-indexed)

#### offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

#### Inherited from

[`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md#loc)

***

### type

> `readonly` **type**: `"ArrayValueNode"`

Defined in: [core/src/types/ast.ts:551](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/core/src/types/ast.ts#L551)

#### Overrides

[`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md#type)