# BuildCompilationDiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: BuildCompilationDiffOptions

Defined in: [cli/src/utils/diff-report.ts:106](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L106)

## Properties

### dropsRecords?

> `optional` **dropsRecords?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:134](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L134)

Compile takes records out of the manifest, as their files are below a link now

***

### entryPath

> **entryPath**: `string`

Defined in: [cli/src/utils/diff-report.ts:109](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L109)

***

### header?

> `optional` **header?**: `string`

Defined in: [cli/src/utils/diff-report.ts:138](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L138)

The configured header. The planned content holds it, and older versions wrote it into JSON hook files

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:112](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L112)

***

### keepsManifest?

> `optional` **keepsManifest?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:120](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L120)

Compile writes the generated files manifest for this project

***

### keptFiles?

> `optional` **keptFiles?**: readonly `string`[]

Defined in: [cli/src/utils/diff-report.ts:132](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L132)

Files of installed skills, which no cleanup removes

***

### linkedSkills?

> `optional` **linkedSkills?**: `LinkedSkills`

Defined in: [cli/src/utils/diff-report.ts:130](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L130)

Skill folders which are links

***

### manifest?

> `optional` **manifest?**: `GeneratedManifest`

Defined in: [cli/src/utils/diff-report.ts:122](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L122)

The generated files manifest, read as compile reads it

***

### markers?

> `optional` **markers?**: [`MarkerMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/MarkerMode/index.md)

Defined in: [cli/src/utils/diff-report.ts:116](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L116)

Marker mode of the project, which decides how files are compared

***

### omittedDirectories?

> `optional` **omittedDirectories?**: readonly [`OmittedManagedDirectory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OmittedManagedDirectory/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:114](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L114)

Directories of omitted outputs, from the compiler plan, so removed files are reported

***

### onMarkerDrift?

> `optional` **onMarkerDrift?**: (`path`) => `void`

Defined in: [cli/src/utils/diff-report.ts:118](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L118)

Called for a changed file that differs only in its marker or in marker-like text

#### Parameters

##### path

`string`

#### Returns

`void`

***

### outputRoot

> **outputRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:108](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L108)

***

### outputs

> **outputs**: `Map`\<`string`, [`FormatterOutput`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/FormatterOutput/index.md)\>

Defined in: [cli/src/utils/diff-report.ts:110](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L110)

***

### overwrite?

> `optional` **overwrite?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:140](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L140)

Compile replaces files of the user, as `output.overwrite` says

***

### partial?

> `optional` **partial?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:136](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L136)

A resource-only run, which compile gives no managed cleanup

***

### projectRoot

> **projectRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:107](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L107)

***

### recovered?

> `optional` **recovered?**: `ReadonlySet`\<`string`\>

Defined in: [cli/src/utils/diff-report.ts:144](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L144)

Files of a recovered copy, whose mode compile keeps

***

### scope?

> `optional` **scope?**: `ManifestScope`

Defined in: [cli/src/utils/diff-report.ts:124](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L124)

What this run covers, as in the manifest

***

### sharedSettings?

> `optional` **sharedSettings?**: `ReadonlySet`\<`string`\>

Defined in: [cli/src/utils/diff-report.ts:142](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L142)

Settings files which another build of the config can write too

***

### skillSources?

> `optional` **skillSources?**: `ReadSources`

Defined in: [cli/src/utils/diff-report.ts:126](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L126)

Which sources supplied the skills

***

### staleFiles?

> `optional` **staleFiles?**: readonly `string`[]

Defined in: [cli/src/utils/diff-report.ts:128](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L128)

Files that compile would remove by the manifest, relative to the output root

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:111](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/cli/src/utils/diff-report.ts#L111)