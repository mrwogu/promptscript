# CanonicalNode

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CanonicalNode

Defined in: [core/src/types/ast.ts:509](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/ast.ts#L509)

Base interface for immutable canonical AST nodes.

## Extended by

- [`ScalarValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ScalarValueNode/index.md)
- [`TextValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextValueNode/index.md)
- [`TemplateValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/TemplateValueNode/index.md)
- [`TypeExpressionValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/TypeExpressionValueNode/index.md)
- [`ArrayElementNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ArrayElementNode/index.md)
- [`ArrayValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ArrayValueNode/index.md)
- [`ObjectFieldNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ObjectFieldNode/index.md)
- [`ObjectValueNode`](https://getpromptscript.dev/api-reference/core/src/interfaces/ObjectValueNode/index.md)
- [`TextEntry`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextEntry/index.md)
- [`FieldEntry`](https://getpromptscript.dev/api-reference/core/src/interfaces/FieldEntry/index.md)
- [`ListEntry`](https://getpromptscript.dev/api-reference/core/src/interfaces/ListEntry/index.md)
- [`InlineUseEntry`](https://getpromptscript.dev/api-reference/core/src/interfaces/InlineUseEntry/index.md)
- [`PresentationEntry`](https://getpromptscript.dev/api-reference/core/src/interfaces/PresentationEntry/index.md)
- [`BlockBody`](https://getpromptscript.dev/api-reference/core/src/interfaces/BlockBody/index.md)
- [`CanonicalBlock`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalBlock/index.md)
- [`CanonicalExtendBlock`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalExtendBlock/index.md)
- [`CanonicalOverrideBlock`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalOverrideBlock/index.md)
- [`InheritOperation`](https://getpromptscript.dev/api-reference/core/src/interfaces/InheritOperation/index.md)
- [`UseOperation`](https://getpromptscript.dev/api-reference/core/src/interfaces/UseOperation/index.md)
- [`BlockOperation`](https://getpromptscript.dev/api-reference/core/src/interfaces/BlockOperation/index.md)
- [`ExtendOperation`](https://getpromptscript.dev/api-reference/core/src/interfaces/ExtendOperation/index.md)
- [`OverrideOperation`](https://getpromptscript.dev/api-reference/core/src/interfaces/OverrideOperation/index.md)
- [`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md)

## Properties

### loc

> `readonly` **loc**: `object`

Defined in: [core/src/types/ast.ts:511](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/ast.ts#L511)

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

***

### type

> `readonly` **type**: `string`

Defined in: [core/src/types/ast.ts:510](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/ast.ts#L510)