# CompilationDiffChange

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompilationDiffChange

Defined in: [cli/src/utils/diff-report.ts:63](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L63)

## Properties

### content?

> `optional` **content?**: `string`

Defined in: [cli/src/utils/diff-report.ts:71](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L71)

***

### contentHash?

> `optional` **contentHash?**: `string`

Defined in: [cli/src/utils/diff-report.ts:70](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L70)

***

### kind

> **kind**: [`DiffChangeKind`](https://getpromptscript.dev/api-reference/cli/src/type-aliases/DiffChangeKind/index.md)

Defined in: [cli/src/utils/diff-report.ts:67](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L67)

***

### location?

> `optional` **location?**: [`DiffLocation`](https://getpromptscript.dev/api-reference/cli/src/interfaces/DiffLocation/index.md)

Defined in: [cli/src/utils/diff-report.ts:73](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L73)

***

### mode?

> `optional` **mode?**: `number`

Defined in: [cli/src/utils/diff-report.ts:69](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L69)

***

### ownership

> **ownership**: [`DiffOwnership`](https://getpromptscript.dev/api-reference/cli/src/type-aliases/DiffOwnership/index.md)

Defined in: [cli/src/utils/diff-report.ts:68](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L68)

***

### path

> **path**: `string`

Defined in: [cli/src/utils/diff-report.ts:65](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L65)

***

### source

> **source**: `string`

Defined in: [cli/src/utils/diff-report.ts:66](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L66)

***

### target

> **target**: `string`

Defined in: [cli/src/utils/diff-report.ts:64](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L64)

***

### warnings?

> `optional` **warnings?**: [`DiffWarning`](https://getpromptscript.dev/api-reference/cli/src/interfaces/DiffWarning/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:72](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L72)