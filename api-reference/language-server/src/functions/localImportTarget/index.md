# localImportTarget()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: localImportTarget()

> **localImportTarget**(`path`, `fromFile`, `folders`): `string` \| `undefined`

Defined in: [language-server/src/local-import.ts:35](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/local-import.ts#L35)

The file of a relative import, with the checks of the resolver. Nothing when it does not
exist, or when the path or a link leads out of the project. The reason is not said, because
it would tell about files out of the project.

## Parameters

### path

#### isRelative

`boolean`

Whether this is a relative path

#### loc

\{ `[OTHER_PLACES]?`: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]; `[TEXT_PARTS]?`: readonly `object`[]; `column`: `number`; `file`: `string`; `line`: `number`; `offset?`: `number`; \}

Source location

#### loc.[OTHER_PLACES]?

readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

#### loc.[TEXT_PARTS]?

readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

#### loc.column

`number`

Column number (1-indexed)

#### loc.file

`string`

File path

#### loc.line

`number`

Line number (1-indexed)

#### loc.offset?

`number`

Byte offset from start of file

#### namespace?

`string`

Namespace (e.g., "core" from "@core/...")

#### raw

`string`

Original string representation

#### segments

readonly `string`[]

Path segments

#### type

`"PathReference"`

Node type discriminator

#### version?

`string`

Version constraint

### fromFile

`string`

### folders

readonly `string`[]

## Returns

`string` \| `undefined`