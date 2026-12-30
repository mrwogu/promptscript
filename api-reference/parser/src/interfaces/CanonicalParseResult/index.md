# CanonicalParseResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CanonicalParseResult

Defined in: [parser/src/parse.ts:66](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L66)

Result of parsing PromptScript into the immutable canonical AST.

## Properties

### ast

> **ast**: [`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md) \| `null`

Defined in: [parser/src/parse.ts:68](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L68)

The canonical AST, or null if parsing failed with tolerant=false.

***

### comments

> **comments**: readonly [`Comment`](https://getpromptscript.dev/api-reference/parser/src/interfaces/Comment/index.md)[]

Defined in: [parser/src/parse.ts:72](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L72)

Comments in source order. They are not part of the AST.

***

### errors

> **errors**: [`ParseError`](https://getpromptscript.dev/api-reference/core/src/classes/ParseError/index.md)[]

Defined in: [parser/src/parse.ts:70](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/parser/src/parse.ts#L70)

List of errors encountered during parsing.