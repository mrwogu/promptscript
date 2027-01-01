# MetaBlock

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MetaBlock

Defined in: [core/src/types/ast.ts:176](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L176)

Metadata block containing file identification.

## Example

```promptscript
@meta {
  id: "my-project"
  syntax: "1.0.0"
  params: {
    projectName: string
    strict?: boolean = true
  }
}
```

## Extends

- [`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md)

## Properties

### defaultNodes?

> `optional` **defaultNodes?**: `Record`\<`string`, [`ValueNode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ValueNode/index.md)\>

Defined in: [core/src/types/ast.ts:193](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L193)

The same for the parameter defaults in `params`, by parameter name

***

### fieldLocs?

> `optional` **fieldLocs?**: `Record`\<`string`, [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)\>

Defined in: [core/src/types/ast.ts:186](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L186)

Source position of each field key, including `params`. Set by the parser and used by the
printer. Not updated by inheritance merges, so read it only on a freshly parsed program.

***

### fieldNodes?

> `optional` **fieldNodes?**: `Record`\<`string`, [`ValueNode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ValueNode/index.md)\>

Defined in: [core/src/types/ast.ts:191](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L191)

Arrays and objects of the fields as written, with their positions, by field key. Set and
used like `fieldLocs`.

***

### fields

> **fields**: `Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [core/src/types/ast.ts:179](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L179)

Key-value pairs

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:16](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L16)

Source location

#### Inherited from

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`loc`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#loc)

***

### params?

> `optional` **params?**: [`ParamDefinition`](https://getpromptscript.dev/api-reference/core/src/interfaces/ParamDefinition/index.md)[]

Defined in: [core/src/types/ast.ts:181](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L181)

Template parameter definitions (for parameterized inheritance)

***

### type

> `readonly` **type**: `"MetaBlock"`

Defined in: [core/src/types/ast.ts:177](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/ast.ts#L177)

Node type discriminator

#### Overrides

[`BaseNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/BaseNode/index.md#type)