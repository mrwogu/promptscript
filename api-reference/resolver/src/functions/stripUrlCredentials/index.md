# stripUrlCredentials()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: stripUrlCredentials()

> **stripUrlCredentials**(`url`): `string`

Defined in: [resolver/src/git-url-utils.ts:670](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/git-url-utils.ts#L670)

One repository URL without its user name and password. The value is not split
into words, so the password may hold any character but `/`, `?` and `#`.
Anything else the value holds is treated as a message.

## Parameters

### url

`string`

## Returns

`string`