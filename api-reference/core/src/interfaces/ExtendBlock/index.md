# ExtendBlock

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ExtendBlock

Defined in: [core/src/types/ast.ts:353](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L353)

Extension block that modifies an existing block.

## Example

```promptscript
@extend identity {
  """
  Additional context.
  """
}

@extend standards.code {
  frameworks: [react]
}
```

## Extends

- [`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md)

## Properties

### canonicalBody?

> `optional` **canonicalBody?**: [`BlockBody`](https://getpromptscript.dev/api-reference/core/src/interfaces/BlockBody/index.md)

Defined in: [core/src/types/ast.ts:360](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L360)

Ordered compatibility metadata retained for canonical consumers

***

### content

> **content**: [`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

Defined in: [core/src/types/ast.ts:358](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L358)

Content to merge

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### replacements?

> `optional` **replacements?**: [`ReplaceModifier`](https://getpromptscript.dev/api-reference/core/src/interfaces/ReplaceModifier/index.md)[]

Defined in: [core/src/types/ast.ts:362](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L362)

Fields whose complete prior values must be replaced

***

### targetPath

> **targetPath**: `string`

Defined in: [core/src/types/ast.ts:356](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L356)

Dot-separated path to target (e.g., "standards.code")

***

### type

> `readonly` **type**: `"ExtendBlock"`

Defined in: [core/src/types/ast.ts:354](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/ast.ts#L354)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)