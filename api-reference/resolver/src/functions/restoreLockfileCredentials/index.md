# restoreLockfileCredentials()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: restoreLockfileCredentials()

> **restoreLockfileCredentials**(`lockfile`, `configuredUrls`): [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [resolver/src/lock-credentials.ts:297](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/lock-credentials.ts#L297)

The lockfile to work with: a repository that the config names gets the URL
from the config, so clones and cache folders use its credentials.

## Parameters

### lockfile

[`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Lockfile as read from disk, old or new

### configuredUrls

readonly `string`[]

Repository URLs of the config

## Returns

[`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)