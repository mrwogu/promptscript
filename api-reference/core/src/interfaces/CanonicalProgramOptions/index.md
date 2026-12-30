# CanonicalProgramOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CanonicalProgramOptions

Defined in: [core/src/canonical-ast.ts:68](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L68)

## Properties

### agentProvenance?

> `readonly` `optional` **agentProvenance?**: readonly `object`[]

Defined in: [core/src/canonical-ast.ts:71](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L71)

***

### loc

> `readonly` **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/canonical-ast.ts:73](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L73)

***

### meta?

> `readonly` `optional` **meta?**: `object`

Defined in: [core/src/canonical-ast.ts:69](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L69)

#### defaultNodes?

> `readonly` `optional` **defaultNodes?**: `object`

The same for the parameter defaults in `params`, by parameter name

##### Index Signature

\[`key`: `string`\]: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly ...[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: ...; `type`: ...; `value`: ...; \} \| \{\[`key`: ...\]: ...; \} \| \{ `loc`: ...; `name`: ...; `type`: ...; \})[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}

#### fieldLocs?

> `readonly` `optional` **fieldLocs?**: `object`

Source position of each field key, including `params`. Set by the parser and used by the
printer. Not updated by inheritance merges, so read it only on a freshly parsed program.

##### Index Signature

\[`key`: `string`\]: `object`

#### fieldNodes?

> `readonly` `optional` **fieldNodes?**: `object`

Arrays and objects of the fields as written, with their positions, by field key. Set and
used like `fieldLocs`.

##### Index Signature

\[`key`: `string`\]: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly ...[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: ...; `type`: ...; `value`: ...; \} \| \{\[`key`: ...\]: ...; \} \| \{ `loc`: ...; `name`: ...; `type`: ...; \})[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}

#### fields

> `readonly` **fields**: `object`

Key-value pairs

##### Index Signature

\[`key`: `string`\]: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...[]; `type`: `"TypeExpression"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextContent"`; `value`: `string`; \} \| readonly PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...[] \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| \{ ...; \} \| readonly (Primitiv...; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateExpression"`; \}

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

> `readonly` `optional` **params?**: readonly `object`[]

Template parameter definitions (for parameterized inheritance)

#### type

> `readonly` **type**: `"MetaBlock"`

Node type discriminator

***

### operations

> `readonly` **operations**: readonly [`ProgramOperation`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramOperation/index.md)[]

Defined in: [core/src/canonical-ast.ts:70](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L70)

***

### syntaxFeatures?

> `readonly` `optional` **syntaxFeatures?**: readonly `object`[]

Defined in: [core/src/canonical-ast.ts:72](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/canonical-ast.ts#L72)