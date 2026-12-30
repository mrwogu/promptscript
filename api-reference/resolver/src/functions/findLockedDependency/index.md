# findLockedDependency()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: findLockedDependency()

> **findLockedDependency**(`dependencies`, `repoUrl`, `options?`): \[`string`, [`LockfileDependency`](https://getpromptscript.dev/api-reference/core/src/interfaces/LockfileDependency/index.md)\] \| `undefined`

Defined in: [resolver/src/lock-credentials.ts:76](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/lock-credentials.ts#L76)

The lockfile entry of a repository. An entry that stores this URL wins over
one that writes the same repository another way, so each way keeps its pin.

## Parameters

### dependencies

`Record`\<`string`, [`LockfileDependency`](https://getpromptscript.dev/api-reference/core/src/interfaces/LockfileDependency/index.md)\>

Dependencies of the lockfile

### repoUrl

`string`

Repository URL, with or without credentials

### options?

[`LockLookupOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/LockLookupOptions/index.md) = `{}`

## Returns

\[`string`, [`LockfileDependency`](https://getpromptscript.dev/api-reference/core/src/interfaces/LockfileDependency/index.md)\] \| `undefined`

The key and the entry, or undefined

## Throws

ResolveError without `onConflict`, when only other ways to write the
URL are locked, with different pins