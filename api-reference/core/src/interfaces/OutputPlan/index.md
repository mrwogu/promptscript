# OutputPlan

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputPlan

Defined in: [core/src/output-plan.ts:156](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L156)

Shared, filesystem-independent output plan.

`files` is sorted by normalized path. `outputs` and `owners` use the same
deterministic order. Collision resolution happens before any filesystem
consumer sees the plan.

## Properties

### collisions

> **collisions**: [`OutputPlanCollision`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanCollision/index.md)[]

Defined in: [core/src/output-plan.ts:164](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L164)

All collisions, in candidate traversal order.

***

### files

> **files**: [`OutputPlanFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanFile/index.md)[]

Defined in: [core/src/output-plan.ts:158](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L158)

Selected normalized files.

***

### injected

> **injected**: [`OutputPlanFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanFile/index.md)[]

Defined in: [core/src/output-plan.ts:172](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L172)

Selected auto-injected files.

***

### managedOutputDirectories

> **managedOutputDirectories**: `string`[]

Defined in: [core/src/output-plan.ts:174](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L174)

Convenience aliases for managed path consumers.

***

### managedOutputFiles

> **managedOutputFiles**: `string`[]

Defined in: [core/src/output-plan.ts:175](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L175)

***

### managedPaths

> **managedPaths**: [`OutputPlanManagedPaths`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanManagedPaths/index.md)

Defined in: [core/src/output-plan.ts:168](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L168)

Managed paths declared by selected files.

***

### omittedManagedDirectories?

> `optional` **omittedManagedDirectories?**: [`OmittedManagedDirectory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OmittedManagedDirectory/index.md)[]

Defined in: [core/src/output-plan.ts:181](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L181)

Managed directories of outputs that formatters omitted, with their owner.
An omitted output writes nothing, but cleanup still needs its directory to remove files
the owner wrote earlier.

***

### outputs

> **outputs**: `Map`\<`string`, [`OutputPlanFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanFile/index.md)\>

Defined in: [core/src/output-plan.ts:160](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L160)

Selected files indexed by normalized path.

***

### owners

> **owners**: `Map`\<`string`, `string`\>

Defined in: [core/src/output-plan.ts:162](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L162)

Selected owner indexed by normalized path.

***

### readLimits?

> `optional` **readLimits?**: [`OutputReadLimit`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputReadLimit/index.md)[]

Defined in: [core/src/output-plan.ts:166](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L166)

Files which a tool does not read further than a limit.

***

### resources

> **resources**: [`OutputPlanFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputPlanFile/index.md)[]

Defined in: [core/src/output-plan.ts:170](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/output-plan.ts#L170)

Selected nested resources.