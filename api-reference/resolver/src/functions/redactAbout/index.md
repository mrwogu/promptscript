# redactAbout()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactAbout()

> **redactAbout**(`message`, ...`urls`): `string`

Defined in: [resolver/src/git-url-utils.ts:761](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-url-utils.ts#L761)

A message without the credentials of the URLs it is about, such as Git's own
error text. Each of them is removed exactly, also as Git shows it, without its user
part. Then their secret parts are removed, and the credentials of every other URL.

## Parameters

### message

`string`

### urls

...`string`[]

## Returns

`string`