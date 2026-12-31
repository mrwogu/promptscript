# redactRepoUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: redactRepoUrl()

> **redactRepoUrl**(`url`): `string`

Defined in: [resolver/src/git-url-utils.ts:700](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L700)

One repository URL for a message: without its credentials and the values of its query,
and shortened when an `@` in its path may end a user part. To store or compare a URL,
use [stripUrlCredentials](https://getpromptscript.dev/api-reference/resolver/src/functions/stripUrlCredentials/index.md).

## Parameters

### url

`string`

## Returns

`string`