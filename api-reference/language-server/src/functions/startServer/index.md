# startServer()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: startServer()

> **startServer**(`connection`, `options?`): `void`

Defined in: [language-server/src/server.ts:40](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/server.ts#L40)

Connect the analysis functions to an LSP connection.

## Parameters

### connection

`Connection`

### options?

`ProjectOptions`

How to resolve projects. Without it the server knows only single files

## Returns

`void`