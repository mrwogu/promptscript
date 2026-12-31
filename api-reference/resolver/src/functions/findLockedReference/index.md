# findLockedReference()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: findLockedReference()

> **findLockedReference**(`lockfile`, `repoUrl`, `relativePath`, `version`): `string` \| `undefined`

Defined in: [resolver/src/lock-credentials.ts:249](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/lock-credentials.ts#L249)

The lockfile key of the hash of a reference file. `prs lock` can record it under another
spelling of the repository than a reader asks for, so the repository is compared by
[repositoryKey](https://getpromptscript.dev/api-reference/resolver/src/functions/repositoryKey/index.md). Path, version and pinned commit have to be the same.

## Parameters

### lockfile

[`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

### repoUrl

`string`

### relativePath

`string`

### version

`string`

## Returns

`string` \| `undefined`

The key, or nothing when the lockfile has no hash of this file

## Throws

When the spellings record different hashes