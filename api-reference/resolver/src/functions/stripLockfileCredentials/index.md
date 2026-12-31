# stripLockfileCredentials()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: stripLockfileCredentials()

> **stripLockfileCredentials**(`lockfile`, `onConflict?`): [`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Defined in: [resolver/src/lock-credentials.ts:234](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/lock-credentials.ts#L234)

The lockfile to write: no repository URL holds a password or a token.

## Parameters

### lockfile

[`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)

Lockfile with any URLs

### onConflict?

[`LockConflictHandler`](https://getpromptscript.dev/api-reference/resolver/src/type-aliases/LockConflictHandler/index.md)

Takes a pin conflict, which throws without it

## Returns

[`Lockfile`](https://getpromptscript.dev/api-reference/core/src/interfaces/Lockfile/index.md)