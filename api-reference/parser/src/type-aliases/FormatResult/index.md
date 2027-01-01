# FormatResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: FormatResult

> **FormatResult** = \{ `formatted`: `string`; `ok`: `true`; \} \| \{ `errors`: [`ParseError`](https://getpromptscript.dev/api-reference/core/src/classes/ParseError/index.md)[]; `ok`: `false`; `problem`: `"syntax"`; \} \| \{ `ok`: `false`; `problem`: `"unparseable"` \| `"changed"`; \} \| \{ `column`: `number`; `line`: `number`; `message`: `string`; `ok`: `false`; `problem`: `"lossy"`; \}

Defined in: [parser/src/format.ts:11](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/format.ts#L11)

Result of [formatSource](https://getpromptscript.dev/api-reference/parser/src/functions/formatSource/index.md). A failure never carries a text, so a caller
cannot write an unsafe one by mistake.