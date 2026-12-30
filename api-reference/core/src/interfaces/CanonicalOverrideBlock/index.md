# CanonicalOverrideBlock

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CanonicalOverrideBlock

Defined in: [core/src/types/ast.ts:684](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L684)

Immutable canonical override block.

## Extends

- [`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md)

## Properties

### loc

> `readonly` **loc**: `object`

Defined in: [core/src/types/ast.ts:511](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L511)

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

### replacement

> `readonly` **replacement**: \{ `body`: \{ `entries`: readonly (\{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `text`: `string`; `type`: `"TextEntry"`; \} \| \{ `defaultValue?`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `optional?`: `boolean`; `type`: `"FieldEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ListEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `declaration`: \{ `alias?`: `string`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `outputDir?`: `string`; `params?`: readonly `object`[]; `path`: \{ `isRelative`: `boolean`; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `namespace?`: `string`; `raw`: `string`; `segments`: readonly `string`[]; `type`: `"PathReference"`; `version?`: `string`; \}; `type`: `"InlineUseDeclaration"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"InlineUseEntry"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `sectionId?`: `string`; `sectionLoc?`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `source`: `"explicit"` \| `"legacy"`; `title`: `string`; `titleLoc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"PresentationEntry"`; \})[]; `legacyProjection?`: `"TextContent"` \| `"ObjectContent"` \| `"ArrayContent"` \| `"MixedContent"`; `legacyText?`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextContent"`; `value`: `string`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `shape`: `"object"` \| `"text"` \| `"array"` \| `"mixed"`; `type`: `"BlockBody"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"BlockReplacement"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ValueReplacement"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: ...; `type`: ...; `value`: ...; \} \| \{\[`key`: ...\]: ...; \} \| \{ `loc`: ...; `name`: ...; `type`: ...; \})[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `type`: `"TextContent"`; `value`: `string`; \} \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (PrimitiveValue \| .....; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `name`: `string`; `type`: `"TemplateExpression"`; \})[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \}

Defined in: [core/src/types/ast.ts:687](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L687)

#### Union Members

##### Type Literal

\{ `body`: \{ `entries`: readonly (\{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `text`: `string`; `type`: `"TextEntry"`; \} \| \{ `defaultValue?`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `optional?`: `boolean`; `type`: `"FieldEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ListEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `declaration`: \{ `alias?`: `string`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `outputDir?`: `string`; `params?`: readonly `object`[]; `path`: \{ `isRelative`: `boolean`; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `namespace?`: `string`; `raw`: `string`; `segments`: readonly `string`[]; `type`: `"PathReference"`; `version?`: `string`; \}; `type`: `"InlineUseDeclaration"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"InlineUseEntry"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `sectionId?`: `string`; `sectionLoc?`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `source`: `"explicit"` \| `"legacy"`; `title`: `string`; `titleLoc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"PresentationEntry"`; \})[]; `legacyProjection?`: `"TextContent"` \| `"ObjectContent"` \| `"ArrayContent"` \| `"MixedContent"`; `legacyText?`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextContent"`; `value`: `string`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `shape`: `"object"` \| `"text"` \| `"array"` \| `"mixed"`; `type`: `"BlockBody"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"BlockReplacement"`; \}

##### body

> `readonly` **body**: `object`

###### body.entries

> `readonly` **entries**: readonly (\{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `text`: `string`; `type`: `"TextEntry"`; \} \| \{ `defaultValue?`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `optional?`: `boolean`; `type`: `"FieldEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ListEntry"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: ...; `min?`: ...; `options?`: ...; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `params?`: readonly ...[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \} \| \{ `declaration`: \{ `alias?`: `string`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `outputDir?`: `string`; `params?`: readonly `object`[]; `path`: \{ `isRelative`: `boolean`; `loc`: \{ `[OTHER_PLACES]?`: readonly ...[]; `[TEXT_PARTS]?`: readonly ...[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `namespace?`: `string`; `raw`: `string`; `segments`: readonly `string`[]; `type`: `"PathReference"`; `version?`: `string`; \}; `type`: `"InlineUseDeclaration"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"InlineUseEntry"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `sectionId?`: `string`; `sectionLoc?`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `source`: `"explicit"` \| `"legacy"`; `title`: `string`; `titleLoc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"PresentationEntry"`; \})[]

###### body.legacyProjection?

> `readonly` `optional` **legacyProjection?**: `"TextContent"` \| `"ObjectContent"` \| `"ArrayContent"` \| `"MixedContent"`

Original legacy projection, retained across immutable updates

###### body.legacyText?

> `readonly` `optional` **legacyText?**: `object`

Exact resolved text projection when entries retain multiple source fragments

###### body.legacyText.loc

> `readonly` **loc**: `object`

Source location

###### body.legacyText.loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

###### body.legacyText.loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

###### body.legacyText.loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

###### body.legacyText.loc.file

> `readonly` **file**: `string`

File path

###### body.legacyText.loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

###### body.legacyText.loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

###### body.legacyText.type

> `readonly` **type**: `"TextContent"`

Node type discriminator

###### body.legacyText.value

> `readonly` **value**: `string`

Text value (without delimiters)

###### body.loc

> `readonly` **loc**: `object`

###### body.loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

###### body.loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

###### body.loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

###### body.loc.file

> `readonly` **file**: `string`

File path

###### body.loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

###### body.loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

###### body.shape

> `readonly` **shape**: `"object"` \| `"text"` \| `"array"` \| `"mixed"`

###### body.type

> `readonly` **type**: `"BlockBody"`

##### loc

> `readonly` **loc**: `object`

Source location

###### loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

###### loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

###### loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

###### loc.file

> `readonly` **file**: `string`

File path

###### loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

###### loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

##### type

> `readonly` **type**: `"BlockReplacement"`

Node type discriminator

***

##### Type Literal

\{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ValueReplacement"`; `value`: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: ...; `type`: ...; `value`: ...; \} \| \{\[`key`: ...\]: ...; \} \| \{ `loc`: ...; `name`: ...; `type`: ...; \})[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `type`: `"TextContent"`; `value`: `string`; \} \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (PrimitiveValue \| .....; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `name`: `string`; `type`: `"TemplateExpression"`; \})[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}; \}

##### loc

> `readonly` **loc**: `object`

Source location

###### loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

###### loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

###### loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

###### loc.file

> `readonly` **file**: `string`

File path

###### loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

###### loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

##### type

> `readonly` **type**: `"ValueReplacement"`

Node type discriminator

##### value

> `readonly` **value**: \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ScalarValueNode"`; `value`: [`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md); \} \| \{ `elements`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ArrayValueNode"`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TextValueNode"`; `value`: `string`; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `name`: `string`; `type`: `"TemplateValueNode"`; \} \| \{ `expression`: \{ `constraints?`: \{ `max?`: `number`; `min?`: `number`; `options?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: ...; `type`: ...; `value`: ...; \} \| \{\[`key`: ...\]: ...; \} \| \{ `loc`: ...; `name`: ...; `type`: ...; \})[]; \}; `kind`: `"string"` \| `"number"` \| `"boolean"` \| `"list"` \| `"enum"` \| `"range"`; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `params?`: readonly ([`PrimitiveValue`](https://getpromptscript.dev/api-reference/core/src/type-aliases/PrimitiveValue/index.md) \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... \| readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| \{ ...; \} \| \{ ...; \} \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; reado... \| readonly (PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (Primitive... \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `type`: `"TextContent"`; `value`: `string`; \} \| \{\[`key`: `string`\]: PrimitiveValue \| \{ readonly type: "TypeExpression"; readonly kind: "string" \| "number" \| "boolean" \| "list" \| "enum" \| "range"; readonly params?: readonly (PrimitiveValue \| ... 4 more ... \| \{ ...; \})\[\] \| undefined; readonly constraints?: \{ ...; \} \| undefined; readonly loc: \{ ...; \}; \} \| readonly (PrimitiveValue \| .....; \} \| \{ `loc`: \{ `[OTHER_PLACES]?`: ... \| ...; `[TEXT_PARTS]?`: ... \| ...; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: ... \| ...; \}; `name`: `string`; `type`: `"TemplateExpression"`; \})[]; `type`: `"TypeExpression"`; \}; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"TypeExpressionValueNode"`; \} \| \{ `fields`: readonly `object`[]; `loc`: \{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}; `type`: `"ObjectValueNode"`; \}

***

### targetPath

> `readonly` **targetPath**: `string`

Defined in: [core/src/types/ast.ts:686](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L686)

***

### type

> `readonly` **type**: `"CanonicalOverrideBlock"`

Defined in: [core/src/types/ast.ts:685](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/types/ast.ts#L685)

#### Overrides

[`CanonicalNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md).[`type`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalNode/index.md#type)