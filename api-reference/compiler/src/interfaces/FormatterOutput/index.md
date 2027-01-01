# FormatterOutput

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: FormatterOutput

Defined in: [compiler/src/types.ts:25](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L25)

Output from a formatter.

## Extends

- [`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md)

## Properties

### additionalFiles?

> `optional` **additionalFiles?**: `FormatterOutput`[]

Defined in: [compiler/src/types.ts:40](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L40)

Additional files to generate (e.g., .cursor/commands/, .github/prompts/)

#### Overrides

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`additionalFiles`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#additionalfiles)

***

### composition?

> `optional` **composition?**: [`PromptComposition`](https://getpromptscript.dev/api-reference/core/src/interfaces/PromptComposition/index.md)[]

Defined in: [compiler/src/types.ts:42](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L42)

Blocks composed into prompts, for the prompt targets. Not part of any written file.

***

### content

> **content**: `string`

Defined in: [core/src/output-plan.ts:22](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L22)

File contents.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`content`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#content)

***

### managedOutputDirectories?

> `optional` **managedOutputDirectories?**: `string`[]

Defined in: [core/src/output-plan.ts:32](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L32)

Relative directories managed by this artifact.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`managedOutputDirectories`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#managedoutputdirectories)

***

### managedOutputFiles?

> `optional` **managedOutputFiles?**: `string`[]

Defined in: [core/src/output-plan.ts:34](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L34)

Relative files managed by this artifact.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`managedOutputFiles`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#managedoutputfiles)

***

### maxBytes?

> `optional` **maxBytes?**: `number`

Defined in: [core/src/output-plan.ts:50](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L50)

The tool of the target reads only so many bytes of this file.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`maxBytes`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#maxbytes)

***

### merge?

> `optional` **merge?**: [`StructuredMergePlan`](https://getpromptscript.dev/api-reference/core/src/interfaces/StructuredMergePlan/index.md)

Defined in: [core/src/output-plan.ts:28](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L28)

Optional structured merge instructions.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`merge`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#merge)

***

### mode?

> `optional` **mode?**: `number`

Defined in: [core/src/output-plan.ts:24](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L24)

Optional Unix file mode.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`mode`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#mode)

***

### modeAdvisory?

> `optional` **modeAdvisory?**: `boolean`

Defined in: [core/src/output-plan.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L26)

Executable mode differences are informational when checking this output.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`modeAdvisory`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#modeadvisory)

***

### omit?

> `optional` **omit?**: `boolean`

Defined in: [core/src/output-plan.ts:41](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L41)

Plan nothing for this artifact. A formatter sets it when it has no file to write,
for example a prompt target in a program without prompts.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`omit`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#omit)

***

### path

> **path**: `string`

Defined in: [compiler/src/types.ts:27](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L27)

Output file path

#### Overrides

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`path`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#path)

***

### rank?

> `optional` **rank?**: [`SharedFileRank`](https://getpromptscript.dev/api-reference/core/src/type-aliases/SharedFileRank/index.md)

Defined in: [core/src/output-plan.ts:48](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L48)

Rank of this main file, when it is not the one of its target.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`rank`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#rank)

***

### repeatsMainFile?

> `optional` **repeatsMainFile?**: `boolean`

Defined in: [core/src/output-plan.ts:46](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L46)

All text of this additional file is in the main file of its target too, so nothing is lost
when the main file of another target replaces it.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`repeatsMainFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#repeatsmainfile)

***

### retiredOutputFiles?

> `optional` **retiredOutputFiles?**: [`RetiredOutputFile`](https://getpromptscript.dev/api-reference/core/src/interfaces/RetiredOutputFile/index.md)[]

Defined in: [core/src/output-plan.ts:36](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L36)

Files which cleanup removes while they still hold the given content.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`retiredOutputFiles`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#retiredoutputfiles)

***

### source?

> `optional` **source?**: `string`

Defined in: [compiler/src/types.ts:31](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L31)

Source entry used to produce this output.

***

### target?

> `optional` **target?**: `string`

Defined in: [compiler/src/types.ts:29](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L29)

Target formatter that produced this output.

***

### truncatedFromBytes?

> `optional` **truncatedFromBytes?**: `number`

Defined in: [core/src/output-plan.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L54)

Full UTF-8 byte length before the output was cut to fit `maxBytes`.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`truncatedFromBytes`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#truncatedfrombytes)

***

### truncateToMaxBytes?

> `optional` **truncateToMaxBytes?**: `boolean`

Defined in: [core/src/output-plan.ts:52](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L52)

Cut `content` to `maxBytes` UTF-8 bytes after path tokens, markers, headers, and formatting.

#### Inherited from

[`OutputArtifact`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md).[`truncateToMaxBytes`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputArtifact/index.md#truncatetomaxbytes)

***

### warnings?

> `optional` **warnings?**: `object`[]

Defined in: [compiler/src/types.ts:33](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/compiler/src/types.ts#L33)

Target compatibility warnings produced during formatting

#### code

> **code**: `string`

#### location?

> `optional` **location?**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

#### message

> **message**: `string`

#### suggestion?

> `optional` **suggestion?**: `string`