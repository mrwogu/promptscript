# redactRepoUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactRepoUrl()

> **redactRepoUrl**(`url`): `string`

Defined in: [resolver/src/git-url-utils.ts:446](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-url-utils.ts#L446)

One repository URL without its user name and password. The value is not split
into words, so the password may hold any character but `/`, `?` and `#`.
Anything else the value holds is treated as a message.

## Parameters

### url

`string`

## Returns

`string`