# CompileError

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompileError

Defined in: [compiler/src/types.ts:218](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L218)

Compilation error with additional metadata.

## Properties

### agentName?

> `optional` **agentName?**: `string`

Defined in: [compiler/src/types.ts:240](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L240)

First agent name included in the diagnostic

***

### causeCode?

> `optional` **causeCode?**: `string`

Defined in: [compiler/src/types.ts:226](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L226)

Code of the underlying error, such as the parser code behind a resolve error

***

### code

> **code**: `string`

Defined in: [compiler/src/types.ts:222](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L222)

Error code or rule ID

***

### conflicts?

> `optional` **conflicts?**: [`AgentConflict`](https://getpromptscript.dev/api-reference/core/src/interfaces/AgentConflict/index.md)[]

Defined in: [compiler/src/types.ts:238](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L238)

All agent conflicts included in the diagnostic

***

### format?

> `optional` **format?**: () => `string`

Defined in: [compiler/src/types.ts:242](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L242)

Format error for display

#### Returns

`string`

***

### location?

> `optional` **location?**: `object`

Defined in: [compiler/src/types.ts:230](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L230)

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

Defined in: [compiler/src/types.ts:224](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L224)

Error message

***

### name

> **name**: `string`

Defined in: [compiler/src/types.ts:220](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L220)

Error name/type

***

### provenance?

> `optional` **provenance?**: [`AgentProvenance`](https://getpromptscript.dev/api-reference/core/src/interfaces/AgentProvenance/index.md)[]

Defined in: [compiler/src/types.ts:236](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L236)

Agent provenance when resolution reports a name conflict

***

### suggestion?

> `optional` **suggestion?**: `string`

Defined in: [compiler/src/types.ts:228](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/compiler/src/types.ts#L228)

Suggested fix, when the validator rule that reported the error has one