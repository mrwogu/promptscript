# CompileError

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompileError

Defined in: [browser-compiler/src/compiler.ts:111](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L111)

Compilation error with additional metadata.

## Properties

### code

> **code**: `string`

Defined in: [browser-compiler/src/compiler.ts:115](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L115)

Error code or rule ID

***

### location?

> `optional` **location?**: `object`

Defined in: [browser-compiler/src/compiler.ts:121](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L121)

Source location

#### column?

> `optional` **column?**: `number`

#### file?

> `optional` **file?**: `string`

#### line?

> `optional` **line?**: `number`

***

### message

> **message**: `string`

Defined in: [browser-compiler/src/compiler.ts:117](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L117)

Error message

***

### name

> **name**: `string`

Defined in: [browser-compiler/src/compiler.ts:113](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L113)

Error name/type

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [browser-compiler/src/compiler.ts:119](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L119)

Suggested fix, when the validator rule that reported the error has one