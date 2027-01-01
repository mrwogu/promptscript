# formatSource()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: formatSource()

> **formatSource**(`source`, `filename?`): [`FormatResult`](https://getpromptscript.dev/api-reference/parser/src/type-aliases/FormatResult/index.md)

Defined in: [parser/src/format.ts:25](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/format.ts#L25)

Print a source in its canonical form, but only when the printed text parses to
the same program and holds everything that was written. A source with errors is
never formatted.

## Parameters

### source

`string`

PromptScript source code

### filename?

`string`

Filename for error reporting

## Returns

[`FormatResult`](https://getpromptscript.dev/api-reference/parser/src/type-aliases/FormatResult/index.md)