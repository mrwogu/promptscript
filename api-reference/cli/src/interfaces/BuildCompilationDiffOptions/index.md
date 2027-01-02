# BuildCompilationDiffOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: BuildCompilationDiffOptions

Defined in: [cli/src/utils/diff-report.ts:107](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L107)

## Properties

### dropsRecords?

> `optional` **dropsRecords?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:135](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L135)

Compile takes records out of the manifest, as their files are below a link now

***

### entryPath

> **entryPath**: `string`

Defined in: [cli/src/utils/diff-report.ts:110](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L110)

***

### header?

> `optional` **header?**: `string`

Defined in: [cli/src/utils/diff-report.ts:139](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L139)

The configured header. The planned content holds it, and older versions wrote it into JSON hook files

***

### includeContent?

> `optional` **includeContent?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:113](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L113)

***

### keepsManifest?

> `optional` **keepsManifest?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:121](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L121)

Compile writes the generated files manifest for this project

***

### keptFiles?

> `optional` **keptFiles?**: readonly `string`[]

Defined in: [cli/src/utils/diff-report.ts:133](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L133)

Files of installed skills, which no cleanup removes

***

### linkedSkills?

> `optional` **linkedSkills?**: `LinkedSkills`

Defined in: [cli/src/utils/diff-report.ts:131](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L131)

Skill folders which are links

***

### manifest?

> `optional` **manifest?**: `GeneratedManifest`

Defined in: [cli/src/utils/diff-report.ts:123](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L123)

The generated files manifest, read as compile reads it

***

### markers?

> `optional` **markers?**: [`MarkerMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/MarkerMode/index.md)

Defined in: [cli/src/utils/diff-report.ts:117](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L117)

Marker mode of the project, which decides how files are compared

***

### omittedDirectories?

> `optional` **omittedDirectories?**: readonly [`OmittedManagedDirectory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OmittedManagedDirectory/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:115](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L115)

Directories of omitted outputs, from the compiler plan, so removed files are reported

***

### onMarkerDrift?

> `optional` **onMarkerDrift?**: (`path`) => `void`

Defined in: [cli/src/utils/diff-report.ts:119](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L119)

Called for a changed file that differs only in its marker or in marker-like text

#### Parameters

##### path

`string`

#### Returns

`void`

***

### outputRoot

> **outputRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:109](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L109)

***

### outputs

> **outputs**: `Map`\<`string`, [`FormatterOutput`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/FormatterOutput/index.md)\>

Defined in: [cli/src/utils/diff-report.ts:111](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L111)

***

### overwrite?

> `optional` **overwrite?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:141](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L141)

Compile replaces files of the user, as `output.overwrite` says

***

### partial?

> `optional` **partial?**: `boolean`

Defined in: [cli/src/utils/diff-report.ts:137](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L137)

A resource-only run, which compile gives no managed cleanup

***

### projectRoot

> **projectRoot**: `string`

Defined in: [cli/src/utils/diff-report.ts:108](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L108)

***

### recovered?

> `optional` **recovered?**: `ReadonlySet`\<`string`\>

Defined in: [cli/src/utils/diff-report.ts:145](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L145)

Files of a recovered copy, which compile keeps as they are

***

### scope?

> `optional` **scope?**: `ManifestScope`

Defined in: [cli/src/utils/diff-report.ts:125](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L125)

What this run covers, as in the manifest

***

### sharedSettings?

> `optional` **sharedSettings?**: `ReadonlySet`\<`string`\>

Defined in: [cli/src/utils/diff-report.ts:143](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L143)

Settings files which another build of the config can write too

***

### skillSources?

> `optional` **skillSources?**: `ReadSources`

Defined in: [cli/src/utils/diff-report.ts:127](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L127)

Which sources supplied the skills

***

### staleFiles?

> `optional` **staleFiles?**: readonly `string`[]

Defined in: [cli/src/utils/diff-report.ts:129](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L129)

Files that compile would remove by the manifest, relative to the output root

***

### warnings

> **warnings**: [`ValidationMessage`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidationMessage/index.md)[]

Defined in: [cli/src/utils/diff-report.ts:112](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/utils/diff-report.ts#L112)