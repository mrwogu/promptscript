# repositoryAddress()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: repositoryAddress()

> **repositoryAddress**(`url`): `string`

Defined in: [core/src/file-origin.ts:57](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/file-origin.ts#L57)

The one spelling of the address a repository is fetched from: host and path, without user,
default port, query, fragment or `.git`. HTTPS and SSH give the same address. `http://`,
`git://` and local paths keep their scheme, so they never equal it. Text without a scheme
which is not the `host:path` form of SSH is a local path, as Git reads it.

## Parameters

### url

`string`

## Returns

`string`