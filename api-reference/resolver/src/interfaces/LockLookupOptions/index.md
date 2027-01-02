# LockLookupOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: LockLookupOptions

Defined in: [resolver/src/lock-credentials.ts:54](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/lock-credentials.ts#L54)

What [findLockedDependency](https://getpromptscript.dev/api-reference/resolver/src/functions/findLockedDependency/index.md) accepts besides the repository itself.

## Properties

### gitUrl?

> `optional` **gitUrl?**: `boolean`

Defined in: [resolver/src/lock-credentials.ts:58](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/lock-credentials.ts#L58)

Also match the clone URL that an entry stores

***

### onConflict?

> `optional` **onConflict?**: [`LockConflictHandler`](https://getpromptscript.dev/api-reference/resolver/src/type-aliases/LockConflictHandler/index.md)

Defined in: [resolver/src/lock-credentials.ts:63](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/lock-credentials.ts#L63)

For a command that resolves the repository again: called instead of the
throw, and the lookup finds nothing

***

### path?

> `optional` **path?**: `string`

Defined in: [resolver/src/lock-credentials.ts:56](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/lock-credentials.ts#L56)

Path of an import, which an `md` entry of its own can pin