# redactUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactUrl()

> **redactUrl**(`text`): `string`

Defined in: [resolver/src/git-url-utils.ts:617](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L617)

A message that holds URLs, without their user names and passwords. A password
may hold a raw `@`, so everything up to the last one before the path is
removed. A raw `/` or `#` in a password cannot be told apart from the path,
so such a password has to be percent-encoded. Where a URL starts in free text
is a guess: use [redactRepoUrl](https://getpromptscript.dev/api-reference/resolver/src/functions/redactRepoUrl/index.md) for a value known to be one URL.

## Parameters

### text

`string`

## Returns

`string`