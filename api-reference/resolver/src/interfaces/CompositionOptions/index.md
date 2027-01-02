# CompositionOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompositionOptions

Defined in: [resolver/src/skill-composition.ts:54](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L54)

Options for skill composition resolution.

## Properties

### currentFile

> **currentFile**: `string`

Defined in: [resolver/src/skill-composition.ts:63](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L63)

Absolute path of the file being resolved (for cycle detection).

***

### depth?

> `optional` **depth?**: `number`

Defined in: [resolver/src/skill-composition.ts:69](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L69)

Current nesting depth (0-based).

***

### filled?

> `optional` **filled?**: [`FilledText`](https://getpromptscript.dev/api-reference/core/src/classes/FilledText/index.md)

Defined in: [resolver/src/skill-composition.ts:75](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L75)

Counts what parameters fill, for the whole resolution.

***

### hasTargetLists?

> `optional` **hasTargetLists?**: `boolean`

Defined in: [resolver/src/skill-composition.ts:71](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L71)

Whether the composing file has a syntax version with `onlyFor`.

***

### projectRoot?

> `optional` **projectRoot?**: `string`

Defined in: [resolver/src/skill-composition.ts:65](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L65)

Project root used to build portable `composed-from` markers.

***

### resolutionStack?

> `optional` **resolutionStack?**: `Set`\<`string`\>

Defined in: [resolver/src/skill-composition.ts:67](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L67)

Accumulated resolution stack for cycle detection.

***

### resolveFile

> **resolveFile**: (`absPath`, `context?`) => `Promise`\<[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md) \| `ResolvedCompositionFile`\>

Defined in: [resolver/src/skill-composition.ts:56](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L56)

Resolve a sub-skill file through the full resolver pipeline.

#### Parameters

##### absPath

`string`

##### context?

`CompositionResolutionContext`

#### Returns

`Promise`\<[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md) \| `ResolvedCompositionFile`\>

***

### resolvePath

> **resolvePath**: (`ref`, `fromFile`) => `string`

Defined in: [resolver/src/skill-composition.ts:61](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L61)

Resolve a path reference string to an absolute path.

#### Parameters

##### ref

`string`

##### fromFile

`string`

#### Returns

`string`

***

### skillNames?

> `optional` **skillNames?**: `ReadonlySet`\<`string`\>

Defined in: [resolver/src/skill-composition.ts:73](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/skill-composition.ts#L73)

The skills which get the phases. Every skill of the block when it is not set.