# PathReference

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PathReference

Defined in: [core/src/types/ast.ts:263](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L263)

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

Defined in: [core/src/types/ast.ts:274](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L274)

Whether this is a relative path

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### namespace?

> `optional` **namespace?**: `string`

Defined in: [core/src/types/ast.ts:268](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L268)

Namespace (e.g., "core" from "@core/...")

***

### raw

> **raw**: `string`

Defined in: [core/src/types/ast.ts:266](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L266)

Original string representation

***

### segments

> **segments**: `string`[]

Defined in: [core/src/types/ast.ts:270](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L270)

Path segments

***

### type

> `readonly` **type**: `"PathReference"`

Defined in: [core/src/types/ast.ts:264](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L264)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)

***

### version?

> `optional` **version?**: `string`

Defined in: [core/src/types/ast.ts:272](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L272)

Version constraint