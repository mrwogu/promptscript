# EditorToken

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: EditorToken

Defined in: [parser/src/editor.ts:66](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L66)

A token of the source. White space and comments are no tokens.

## Extends

- [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

## Properties

### end

> `readonly` **end**: `number`

Defined in: [parser/src/ranges.ts:11](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L11)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`end`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#end)

***

### isOpen?

> `readonly` `optional` **isOpen?**: `true`

Defined in: [parser/src/editor.ts:69](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L69)

Set for a string or a text without its closing quotes.

***

### start

> `readonly` **start**: `number`

Defined in: [parser/src/ranges.ts:10](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L10)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`start`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#start)

***

### type

> `readonly` **type**: `"PathReference"` \| `"TextBlock"` \| `"RelativePath"` \| `"SshPath"` \| `"Identifier"` \| `"UrlPath"` \| `"Meta"` \| `"Inherit"` \| `"Use"` \| `"As"` \| `"Into"` \| `"Extend"` \| `"True"` \| `"False"` \| `"Null"` \| `"Range"` \| `"Enum"` \| `"StringType"` \| `"NumberType"` \| `"BooleanType"` \| `"TemplateOpen"` \| `"TemplateClose"` \| `"LBrace"` \| `"RBrace"` \| `"At"` \| `"LBracket"` \| `"RBracket"` \| `"LParen"` \| `"RParen"` \| `"Colon"` \| `"Comma"` \| `"Equals"` \| `"Question"` \| `"Bang"` \| `"DotDot"` \| `"Dot"` \| `"Dash"` \| `"StringLiteral"` \| `"EnvVar"` \| `"NumberLiteral"`

Defined in: [parser/src/editor.ts:67](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/editor.ts#L67)