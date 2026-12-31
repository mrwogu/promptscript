# ExampleDefinition

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ExampleDefinition

Defined in: [core/src/types/ast.ts:844](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L844)

Typed representation of an example in the

## Examples

block or within @skills.
This is a helper extraction type (like SkillDefinition), NOT an AST node.

## Properties

### description?

> `optional` **description?**: `string`

Defined in: [core/src/types/ast.ts:850](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L850)

Optional description

***

### input

> **input**: `string` \| [`TextContent`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextContent/index.md)

Defined in: [core/src/types/ast.ts:846](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L846)

Input data for the example

***

### output

> **output**: `string` \| [`TextContent`](https://getpromptscript.dev/api-reference/core/src/interfaces/TextContent/index.md)

Defined in: [core/src/types/ast.ts:848](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/types/ast.ts#L848)

Expected output