# lockRepositoryUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: lockRepositoryUrl()

> **lockRepositoryUrl**(`url`): `string`

Defined in: [resolver/src/lock-credentials.ts:27](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/lock-credentials.ts#L27)

A repository URL as the lockfile stores it: without a user name, a password
or a token. Only the SSH user `git` stays.

## Parameters

### url

`string`

## Returns

`string`