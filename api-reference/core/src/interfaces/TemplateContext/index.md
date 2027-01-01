# TemplateContext

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TemplateContext

Defined in: [core/src/template.ts:49](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L49)

Context for template interpolation.

## Properties

### args?

> `optional` **args?**: readonly [`ParamArgument`](https://getpromptscript.dev/api-reference/core/src/interfaces/ParamArgument/index.md)[]

Defined in: [core/src/template.ts:60](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L60)

The arguments which were written, so that a filled parameter keeps its place

***

### filled?

> `optional` **filled?**: [`FilledText`](https://getpromptscript.dev/api-reference/core/src/classes/FilledText/index.md)

Defined in: [core/src/template.ts:62](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L62)

Counts what the whole resolution fills. Without it, each call has its own count

***

### params

> **params**: `Map`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [core/src/template.ts:51](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L51)

Bound parameter values

***

### sourceFile

> **sourceFile**: `string`

Defined in: [core/src/template.ts:53](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L53)

Source file being interpolated (for error messages)

***

### trustFileValues?

> `optional` **trustFileValues?**: `boolean`

Defined in: [core/src/template.ts:58](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/template.ts#L58)

Whether `__fileValues` can be read. Only for a caller which refuses that key
in the text of a user, see FILE\_VALUES\_KEY.