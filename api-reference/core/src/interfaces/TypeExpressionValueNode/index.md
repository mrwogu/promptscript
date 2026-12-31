# TypeExpressionValueNode

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TypeExpressionValueNode

Defined in: [core/src/types/ast.ts:541](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L541)

Canonical type expression value.

## Extends

- [`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md)

## Properties

### expression

> `readonly` **expression**: `object`

Defined in: [core/src/types/ast.ts:543](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L543)

#### constraints?

> `readonly` `optional` **constraints?**: `object`

Constraints

##### constraints.max?

> `readonly` `optional` **max?**: `number`

##### constraints.min?

> `readonly` `optional` **min?**: `number`

##### constraints.options?

> `readonly` `optional` **options?**: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| \{ readonly type: "TextContent"; readonly value: string; readonly loc: \{ ...; \}; \} \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ... \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextContent"`; `value`: `string`; \} \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly... \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateExpression"`; \})[]

#### kind

> `readonly` **kind**: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`

Type kind

#### loc

> `readonly` **loc**: `object`

Source location

##### loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

##### loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

##### loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

##### loc.file

> `readonly` **file**: `string`

File path

##### loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

##### loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

#### params?

> `readonly` `optional` **params?**: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| \{ readonly type: "TextContent"; readonly value: string; readonly loc: \{ ...; \}; \} \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ... \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextContent"`; `value`: `string`; \} \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly... \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateExpression"`; \})[]

Type parameters

#### type

> `readonly` **type**: `"TypeExpression"`

Node type discriminator

***

### loc

> `readonly` **loc**: `object`

Defined in: [core/src/types/ast.ts:511](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L511)

#### \[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

#### \[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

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

> `readonly` **type**: `"TypeExpressionValueNode"`

Defined in: [core/src/types/ast.ts:542](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L542)

#### Overrides

[`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md#type)