# redactMessage()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactMessage()

> **redactMessage**(`text`, ...`urls`): `string`

Defined in: [resolver/src/git-url-utils.ts:460](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-url-utils.ts#L460)

A message without the credentials of URLs, also the ones which the folder of a
cached repository is named after.

## Parameters

### text

`string`

### urls

...`string`[]

## Returns

`string`