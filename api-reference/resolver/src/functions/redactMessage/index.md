# redactMessage()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactMessage()

> **redactMessage**(`text`, ...`urls`): `string`

Defined in: [resolver/src/git-url-utils.ts:460](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-url-utils.ts#L460)

A message without the credentials of URLs, also the ones which the folder of a
cached repository is named after.

## Parameters

### text

`string`

### urls

...`string`[]

## Returns

`string`