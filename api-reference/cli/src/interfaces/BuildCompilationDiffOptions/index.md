# BuildCompilationDiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: BuildCompilationDiffOptions

Defined in: [cli/src/utils/diff-report.ts:90](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L90)

## Properties

### entryPath

> **entryPath**: `string`

Defined in: [cli/src/utils/diff-report.ts:93](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L93)

***

### header?

> `optional` **header?**: `string`

Defined in: [cli/src/utils/diff-report.ts:102](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L102)

The configured header, which older versions also wrote into JSON hook files

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:96](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L96)

***

### omittedDirectories?

> `optional` **omittedDirectories?**: readonly [`OmittedManagedDirectory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OmittedManagedDirectory/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:98](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L98)

Directories of omitted outputs, from the compiler plan, so removed files are reported

***

### onMarkerDrift?

> `optional` **onMarkerDrift?**: (`path`) => `void`

Defined in: [cli/src/utils/diff-report.ts:100](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L100)

Called for an unchanged file that differs in its marker or in marker-like text

#### Parameters

##### path

`string`

#### Returns

`void`

***

### outputRoot

> **outputRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:92](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L92)

***

### outputs

> **outputs**: `Map`\<`string`, [`FormatterOutput`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/FormatterOutput/index.md)\>

Defined in: [cli/src/utils/diff-report.ts:94](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L94)

***

### projectRoot

> **projectRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:91](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L91)

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:95](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/cli/src/utils/diff-report.ts#L95)