# InlineUseDeclaration

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: InlineUseDeclaration

Defined in: [core/src/types/ast.ts:237](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L237)

Inline

## Use

declaration within a skill block body.
Same syntax as top-level UseDeclaration but appears inside block content.

## Properties

### alias?

> `optional` **alias?**: `string`

Defined in: [core/src/types/ast.ts:244](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L244)

Alias for the phase

***

### loc

> **loc**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/ast.ts:248](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L248)

Source location

***

### outputDir?

> `optional` **outputDir?**: `string`

Defined in: [core/src/types/ast.ts:246](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L246)

Optional inline output directory (forward-slash relative).

***

### params?

> `optional` **params?**: [`ParamArgument`](https://getpromptscript.dev/api-reference/core/src/interfaces/ParamArgument/index.md)[]

Defined in: [core/src/types/ast.ts:242](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L242)

Template parameters

***

### path

> **path**: [`PathReference`](https://getpromptscript.dev/api-reference/core/src/interfaces/PathReference/index.md)

Defined in: [core/src/types/ast.ts:240](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L240)

Path to the sub-skill file

***

### type

> `readonly` **type**: `"InlineUseDeclaration"`

Defined in: [core/src/types/ast.ts:238](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/core/src/types/ast.ts#L238)