# startServer()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: startServer()

> **startServer**(`connection`, `options?`): `void`

Defined in: [language-server/src/server.ts:40](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/server.ts#L40)

Connect the analysis functions to an LSP connection.

## Parameters

### connection

`Connection`

### options?

`ProjectOptions`

How to resolve projects. Without it the server knows only single files

## Returns

`void`