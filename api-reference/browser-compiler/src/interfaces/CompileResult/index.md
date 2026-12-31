# CompileResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompileResult

Defined in: [browser-compiler/src/compiler.ts:137](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L137)

Result of a compilation.

## Properties

### errors

> **errors**: [`CompileError`](https://getpromptscript.dev/api-reference/browser-compiler/src/interfaces/CompileError/index.md)[]

Defined in: [browser-compiler/src/compiler.ts:149](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L149)

Errors encountered during compilation

***

### outputOwners?

> `optional` **outputOwners?**: `Map`\<`string`, `string`\>

Defined in: [browser-compiler/src/compiler.ts:145](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L145)

Maps each output path to the formatter name that produced it.
 Present on results from BrowserCompiler.compile(); may be absent in
 manually constructed results.

***

### outputPlan?

> `optional` **outputPlan?**: [`OutputPlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlan/index.md)

Defined in: [browser-compiler/src/compiler.ts:147](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L147)

Shared filesystem-independent output plan.

***

### outputs

> **outputs**: `Map`\<`string`, [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)\>

Defined in: [browser-compiler/src/compiler.ts:141](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L141)

Formatter outputs keyed by normalized output path

***

### stats

> **stats**: [`CompileStats`](https://getpromptscript.dev/api-reference/browser-compiler/src/interfaces/CompileStats/index.md)

Defined in: [browser-compiler/src/compiler.ts:153](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L153)

Compilation statistics

***

### success

> **success**: `boolean`

Defined in: [browser-compiler/src/compiler.ts:139](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L139)

Whether compilation succeeded

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [browser-compiler/src/compiler.ts:151](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/browser-compiler/src/compiler.ts#L151)

Warnings from validation