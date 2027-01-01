# lockRepositoryUrl()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: lockRepositoryUrl()

> **lockRepositoryUrl**(`url`): `string`

Defined in: [resolver/src/lock-credentials.ts:27](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/lock-credentials.ts#L27)

A repository URL as the lockfile stores it: without a user name, a password
or a token. Only the SSH user `git` stays.

## Parameters

### url

`string`

## Returns

`string`