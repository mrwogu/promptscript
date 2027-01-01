# ImportPlace

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ImportPlace

Defined in: [language-server/src/navigation.ts:30](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L30)

The path of an `@use` or `@inherit`.

## Extends

- [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

## Properties

### end

> `readonly` **end**: `number`

Defined in: [parser/src/ranges.ts:11](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L11)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`end`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#end)

***

### path

> `readonly` **path**: `object`

Defined in: [language-server/src/navigation.ts:31](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L31)

#### isRelative

> `readonly` **isRelative**: `boolean`

Whether this is a relative path

#### loc

> `readonly` **loc**: `object`

Source location

##### loc.\[OTHER\_PLACES\]?

> `readonly` `optional` **\[OTHER\_PLACES\]?**: readonly \{ readonly file: string; readonly line: number; readonly column: number; readonly offset?: number \| undefined; readonly \[TEXT\_PARTS\]?: readonly \{ readonly text: string; readonly loc: ...; readonly reshaped?: boolean \| undefined; readonly from?: \{ ...; \} \| undefined; readonly copies?: readonly \{ ...; \}\[\] \| undefined;...[]

Where the same value is written too, for example an equal item of two joined lists.

##### loc.\[TEXT\_PARTS\]?

> `readonly` `optional` **\[TEXT\_PARTS\]?**: readonly `object`[]

The texts a joined text was made of, so that each keeps its own position.

##### loc.column

> `readonly` **column**: `number`

Column number (1-indexed)

##### loc.file

> `readonly` **file**: `string`

File path

##### loc.line

> `readonly` **line**: `number`

Line number (1-indexed)

##### loc.offset?

> `readonly` `optional` **offset?**: `number`

Byte offset from start of file

#### namespace?

> `readonly` `optional` **namespace?**: `string`

Namespace (e.g., "core" from "@core/...")

#### raw

> `readonly` **raw**: `string`

Original string representation

#### segments

> `readonly` **segments**: readonly `string`[]

Path segments

#### type

> `readonly` **type**: `"PathReference"`

Node type discriminator

#### version?

> `readonly` `optional` **version?**: `string`

Version constraint

***

### start

> `readonly` **start**: `number`

Defined in: [parser/src/ranges.ts:10](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L10)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`start`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#start)