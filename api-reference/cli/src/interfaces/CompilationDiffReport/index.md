# CompilationDiffReport

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompilationDiffReport

Defined in: [cli/src/utils/diff-report.ts:72](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L72)

## Properties

### $schema

> **$schema**: `"https://getpromptscript.dev/schema/diff/v1.json"`

Defined in: [cli/src/utils/diff-report.ts:73](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L73)

***

### changes

> **changes**: [`CompilationDiffChange`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffChange/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:78](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L78)

***

### contentIncluded

> **contentIncluded**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:75](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L75)

***

### errors

> **errors**: `object`[]

Defined in: [cli/src/utils/diff-report.ts:81](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L81)

#### code?

> `optional` **code?**: `string`

#### location?

> `optional` **location?**: [`DiffLocation`](https://getpromptscript.dev/api-reference/cli/src/interfaces/DiffLocation/index.md)

#### message

> **message**: `string`

#### name?

> `optional` **name?**: `string`

***

### hasChanges

> **hasChanges**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:77](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L77)

***

### success

> **success**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:76](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L76)

***

### summary

> **summary**: [`CompilationDiffSummary`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffSummary/index.md)

Defined in: [cli/src/utils/diff-report.ts:87](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L87)

***

### unsupported

> **unsupported**: [`CompilationDiffChange`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffChange/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:79](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L79)

***

### version

> **version**: `1`

Defined in: [cli/src/utils/diff-report.ts:74](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L74)

***

### warnings

> **warnings**: [`DiffWarning`](https://getpromptscript.dev/api-reference/cli/src/interfaces/DiffWarning/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:80](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L80)