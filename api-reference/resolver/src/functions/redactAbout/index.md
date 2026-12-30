# redactAbout()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactAbout()

> **redactAbout**(`message`, ...`urls`): `string`

Defined in: [resolver/src/git-url-utils.ts:761](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-url-utils.ts#L761)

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