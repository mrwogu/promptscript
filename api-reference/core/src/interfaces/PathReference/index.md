# PathReference

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PathReference

Defined in: [core/src/types/ast.ts:270](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L270)

Reference to another PromptScript file.

Formats:
- Absolute: `@namespace/path/to/file`
- Versioned: `@namespace/path@1.0.0`
- Relative: `./local/file`

## Extends

- [`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md)

## Properties

### isRelative

> **isRelative**: `boolean`

Defined in: [core/src/types/ast.ts:281](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L281)

Whether this is a relative path

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### namespace?

> `optional` **namespace?**: `string`

Defined in: [core/src/types/ast.ts:275](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L275)

Namespace (e.g., "core" from "@core/...")

***

### raw

> **raw**: `string`

Defined in: [core/src/types/ast.ts:273](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L273)

Original string representation

***

### segments

> **segments**: `string`[]

Defined in: [core/src/types/ast.ts:277](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L277)

Path segments

***

### type

> `readonly` **type**: `"PathReference"`

Defined in: [core/src/types/ast.ts:271](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L271)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)

***

### version?

> `optional` **version?**: `string`

Defined in: [core/src/types/ast.ts:279](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L279)

Version constraint