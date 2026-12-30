# sameRepositoryUrls()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: sameRepositoryUrls()

> **sameRepositoryUrls**(`repoUrl`, `registries?`): `string`[]

Defined in: [resolver/src/lock-credentials.ts:318](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/lock-credentials.ts#L318)

A lockfile repository and every registry URL of the config that differs from
it only in credentials. Each of them has its own cache folder.

## Parameters

### repoUrl

`string`

Repository URL of a lockfile key

### registries?

[`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Registry aliases of the config

## Returns

`string`[]