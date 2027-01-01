# OutputArtifact

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: OutputArtifact

Defined in: [core/src/output-plan.ts:18](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L18)

Formatter output shape understood by the shared output planner.

Formatter packages may add fields to this shape, but filesystem consumers
must only depend on these portable fields.

## Extended by

- [`FormatterOutput`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/FormatterOutput/index.md)
- [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

## Properties

### additionalFiles?

> `optional` **additionalFiles?**: `OutputArtifact`[]

Defined in: [core/src/output-plan.ts:30](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L30)

Nested resources emitted with this artifact.

***

### content

> **content**: `string`

Defined in: [core/src/output-plan.ts:22](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L22)

File contents.

***

### managedOutputDirectories?

> `optional` **managedOutputDirectories?**: `string`[]

Defined in: [core/src/output-plan.ts:32](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L32)

Relative directories managed by this artifact.

***

### managedOutputFiles?

> `optional` **managedOutputFiles?**: `string`[]

Defined in: [core/src/output-plan.ts:34](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L34)

Relative files managed by this artifact.

***

### maxBytes?

> `optional` **maxBytes?**: `number`

Defined in: [core/src/output-plan.ts:50](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L50)

The tool of the target reads only so many bytes of this file.

***

### merge?

> `optional` **merge?**: [`StructuredMergePlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/StructuredMergePlan/index.md)

Defined in: [core/src/output-plan.ts:28](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L28)

Optional structured merge instructions.

***

### mode?

> `optional` **mode?**: `number`

Defined in: [core/src/output-plan.ts:24](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L24)

Optional Unix file mode.

***

### modeAdvisory?

> `optional` **modeAdvisory?**: `boolean`

Defined in: [core/src/output-plan.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L26)

Executable mode differences are informational when checking this output.

***

### omit?

> `optional` **omit?**: `boolean`

Defined in: [core/src/output-plan.ts:41](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L41)

Plan nothing for this artifact. A formatter sets it when it has no file to write,
for example a prompt target in a program without prompts.

***

### path

> **path**: `string`

Defined in: [core/src/output-plan.ts:20](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L20)

Relative output path.

***

### rank?

> `optional` **rank?**: [`SharedFileRank`](https://getpromptscript.dev/api-reference/core/src/type-aliases/SharedFileRank/index.md)

Defined in: [core/src/output-plan.ts:48](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L48)

Rank of this main file, when it is not the one of its target.

***

### repeatsMainFile?

> `optional` **repeatsMainFile?**: `boolean`

Defined in: [core/src/output-plan.ts:46](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L46)

All text of this additional file is in the main file of its target too, so nothing is lost
when the main file of another target replaces it.

***

### retiredOutputFiles?

> `optional` **retiredOutputFiles?**: [`RetiredOutputFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/RetiredOutputFile/index.md)[]

Defined in: [core/src/output-plan.ts:36](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L36)

Files which cleanup removes while they still hold the given content.

***

### truncatedFromBytes?

> `optional` **truncatedFromBytes?**: `number`

Defined in: [core/src/output-plan.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L54)

Full UTF-8 byte length before the output was cut to fit `maxBytes`.

***

### truncateToMaxBytes?

> `optional` **truncateToMaxBytes?**: `boolean`

Defined in: [core/src/output-plan.ts:52](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L52)

Cut `content` to `maxBytes` UTF-8 bytes after path tokens, markers, headers, and formatting.