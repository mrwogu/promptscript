# repositoryAddress()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: repositoryAddress()

> **repositoryAddress**(`url`): `string`

Defined in: [resolver/src/git-url-utils.ts:114](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/git-url-utils.ts#L114)

A repository address with its scheme: `host.tld/path` means `https://host.tld/path`.
Every other form, such as `git@host:path` or `file://`, is returned as written.

## Parameters

### url

`string`

## Returns

`string`