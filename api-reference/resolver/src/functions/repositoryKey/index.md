# repositoryKey()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: repositoryKey()

> **repositoryKey**(`url`): `string`

Defined in: [resolver/src/lock-credentials.ts:42](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/lock-credentials.ts#L42)

The name of a repository in comparisons and lookups, the same for all the
ways to write its URL: with or without credentials, a scheme, the SSH form or
a `.git` suffix. Not for storing, which is what [lockRepositoryUrl](https://getpromptscript.dev/api-reference/resolver/src/functions/lockRepositoryUrl/index.md) does.

## Parameters

### url

`string`

## Returns

`string`