# BuildCompilationDiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: BuildCompilationDiffOptions

Defined in: [cli/src/utils/diff-report.ts:104](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L104)

## Properties

### entryPath

> **entryPath**: `string`

Defined in: [cli/src/utils/diff-report.ts:107](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L107)

***

### header?

> `optional` **header?**: `string`

Defined in: [cli/src/utils/diff-report.ts:130](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L130)

The configured header. The planned content holds it, and older versions wrote it into JSON hook files

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:110](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L110)

***

### keepsManifest?

> `optional` **keepsManifest?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:118](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L118)

Compile writes the generated files manifest for this project

***

### manifest?

> `optional` **manifest?**: `GeneratedManifest`

Defined in: [cli/src/utils/diff-report.ts:120](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L120)

The generated files manifest, read as compile reads it

***

### markers?

> `optional` **markers?**: [`MarkerMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/MarkerMode/index.md)

Defined in: [cli/src/utils/diff-report.ts:114](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L114)

Marker mode of the project, which decides how files are compared

***

### omittedDirectories?

> `optional` **omittedDirectories?**: readonly [`OmittedManagedDirectory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OmittedManagedDirectory/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:112](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L112)

Directories of omitted outputs, from the compiler plan, so removed files are reported

***

### onMarkerDrift?

> `optional` **onMarkerDrift?**: (`path`) => `void`

Defined in: [cli/src/utils/diff-report.ts:116](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L116)

Called for a changed file that differs only in its marker or in marker-like text

#### Parameters

##### path

`string`

#### Returns

`void`

***

### outputRoot

> **outputRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:106](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L106)

***

### outputs

> **outputs**: `Map`\<`string`, [`FormatterOutput`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/FormatterOutput/index.md)\>

Defined in: [cli/src/utils/diff-report.ts:108](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L108)

***

### overwrite?

> `optional` **overwrite?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:132](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L132)

Compile replaces files of the user, as `output.overwrite` says

***

### partial?

> `optional` **partial?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:128](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L128)

A resource-only run, which compile gives no managed cleanup

***

### projectRoot

> **projectRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:105](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L105)

***

### scope?

> `optional` **scope?**: `ManifestScope`

Defined in: [cli/src/utils/diff-report.ts:122](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L122)

What this run covers, as in the manifest

***

### sharedSettings?

> `optional` **sharedSettings?**: `ReadonlySet`\<`string`\>

Defined in: [cli/src/utils/diff-report.ts:134](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L134)

Settings files which another build of the config can write too

***

### skillSources?

> `optional` **skillSources?**: `ReadSources`

Defined in: [cli/src/utils/diff-report.ts:124](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L124)

Which sources supplied the skills

***

### staleFiles?

> `optional` **staleFiles?**: readonly `string`[]

Defined in: [cli/src/utils/diff-report.ts:126](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L126)

Files that compile would remove by the manifest, relative to the output root

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:109](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/cli/src/utils/diff-report.ts#L109)