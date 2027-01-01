# CompilationDiffReport

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompilationDiffReport

Defined in: [cli/src/utils/diff-report.ts:88](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L88)

## Properties

### $schema

> **$schema**: `"https://getpromptscript.dev/schema/diff/v1.json"`

Defined in: [cli/src/utils/diff-report.ts:89](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L89)

***

### changes

> **changes**: [`CompilationDiffChange`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffChange/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:94](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L94)

***

### contentIncluded

> **contentIncluded**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:91](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L91)

***

### errors

> **errors**: `object`[]

Defined in: [cli/src/utils/diff-report.ts:97](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L97)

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

Defined in: [cli/src/utils/diff-report.ts:93](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L93)

***

### success

> **success**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:92](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L92)

***

### summary

> **summary**: [`CompilationDiffSummary`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffSummary/index.md)

Defined in: [cli/src/utils/diff-report.ts:103](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L103)

***

### unsupported

> **unsupported**: [`CompilationDiffChange`](https://getpromptscript.dev/api-reference/cli/src/interfaces/CompilationDiffChange/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:95](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L95)

***

### version

> **version**: `1`

Defined in: [cli/src/utils/diff-report.ts:90](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L90)

***

### warnings

> **warnings**: [`DiffWarning`](https://getpromptscript.dev/api-reference/cli/src/interfaces/DiffWarning/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:96](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L96)