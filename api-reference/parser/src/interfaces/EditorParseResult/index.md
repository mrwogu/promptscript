# EditorParseResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: EditorParseResult

Defined in: [parser/src/editor.ts:81](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L81)

What an editor needs of a source, also while it is broken.

## Properties

### ast

> `readonly` **ast**: [`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md)

Defined in: [parser/src/editor.ts:86](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L86)

The AST, also of a broken source. A field without a value and a list item without a text are
left out of it, their tokens are in `tokens`. Compile it only when `errors` is empty.

***

### comments

> `readonly` **comments**: readonly [`Comment`](https://getpromptscript.dev/api-reference/parser/src/interfaces/Comment/index.md)[]

Defined in: [parser/src/editor.ts:88](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L88)

***

### errors

> `readonly` **errors**: readonly [`EditorError`](https://getpromptscript.dev/api-reference/parser/src/interfaces/EditorError/index.md)[]

Defined in: [parser/src/editor.ts:90](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L90)

In source order, at most one for each line. Empty when `parse` accepts the source.

***

### ranges

> `readonly` **ranges**: `ReadonlyMap`\<`number`, [`NodeRanges`](https://getpromptscript.dev/api-reference/parser/src/interfaces/NodeRanges/index.md)\>

Defined in: [parser/src/editor.ts:92](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L92)

The ranges of a node, by the `loc.offset` of the node.

***

### tokens

> `readonly` **tokens**: readonly [`EditorToken`](https://getpromptscript.dev/api-reference/parser/src/interfaces/EditorToken/index.md)[]

Defined in: [parser/src/editor.ts:87](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/parser/src/editor.ts#L87)