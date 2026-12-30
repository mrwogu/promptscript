# LockConflictHandler

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: LockConflictHandler

> **LockConflictHandler** = (`message`) => `void`

Defined in: [resolver/src/lock-credentials.ts:126](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/lock-credentials.ts#L126)

Called when two lockfile entries of one repository, which differ only in the
credentials of their URL, pin different versions or commits.

## Parameters

### message

`string`

## Returns

`void`