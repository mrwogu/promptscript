# WatchOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: WatchOptions

Defined in: [compiler/src/types.ts:291](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L291)

Options for watch mode.

## Properties

### debounce?

> `optional` **debounce?**: `number`

Defined in: [compiler/src/types.ts:297](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L297)

Debounce delay in milliseconds. Defaults to 300.

***

### exclude?

> `optional` **exclude?**: `string`[]

Defined in: [compiler/src/types.ts:295](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L295)

Glob patterns to exclude. Defaults to node_modules.

***

### include?

> `optional` **include?**: `string`[]

Defined in: [compiler/src/types.ts:293](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L293)

Glob patterns for primary files. Resolved dependencies are watched automatically.

***

### onCompile?

> `optional` **onCompile?**: [`WatchCallback`](https://getpromptscript.dev/api-reference/compiler/src/type-aliases/WatchCallback/index.md)

Defined in: [compiler/src/types.ts:299](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L299)

Callback invoked on each recompilation

***

### onError?

> `optional` **onError?**: (`error`) => `void`

Defined in: [compiler/src/types.ts:301](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/compiler/src/types.ts#L301)

Callback invoked on errors

#### Parameters

##### error

`Error`

#### Returns

`void`