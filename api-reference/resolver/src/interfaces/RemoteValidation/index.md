# RemoteValidation

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RemoteValidation

Defined in: [resolver/src/git-registry.ts:1340](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-registry.ts#L1340)

Result of validating remote repository accessibility.

## Properties

### accessible

> **accessible**: `boolean`

Defined in: [resolver/src/git-registry.ts:1342](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-registry.ts#L1342)

Whether the remote repository is accessible

***

### error?

> `optional` **error?**: `string`

Defined in: [resolver/src/git-registry.ts:1346](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-registry.ts#L1346)

Error message describing why the repository is not accessible

***

### headCommit?

> `optional` **headCommit?**: `string`

Defined in: [resolver/src/git-registry.ts:1344](https://github.com/mrwogu/promptscript/blob/45185ae7e3aa9a1410b4350e93b0059a7cafca3a/packages/resolver/src/git-registry.ts#L1344)

HEAD or default branch commit hash (only present when accessible)