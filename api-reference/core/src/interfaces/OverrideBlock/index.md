# OverrideBlock

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OverrideBlock

Defined in: [core/src/types/ast.ts:386](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L386)

Explicit replacement of an existing block or nested value.

## Extends

- [`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md)

## Properties

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### replacement

> **replacement**: [`OverrideReplacement`](https://getpromptscript.dev/api-reference/core/src/type-aliases/OverrideReplacement/index.md)

Defined in: [core/src/types/ast.ts:391](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L391)

Complete replacement value

***

### targetPath

> **targetPath**: `string`

Defined in: [core/src/types/ast.ts:389](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L389)

Dot-separated path to an existing target

***

### type

> `readonly` **type**: `"OverrideBlock"`

Defined in: [core/src/types/ast.ts:387](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L387)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)