# lockRepositoryUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: lockRepositoryUrl()

> **lockRepositoryUrl**(`url`): `string`

Defined in: [resolver/src/lock-credentials.ts:27](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/lock-credentials.ts#L27)

A repository URL as the lockfile stores it: without a user name, a password
or a token. Only the SSH user `git` stays.

## Parameters

### url

`string`

## Returns

`string`