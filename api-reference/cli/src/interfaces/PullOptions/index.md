# PullOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: PullOptions

Defined in: [cli/src/types.ts:135](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L135)

Options for the pull command.

## Properties

### branch?

> `optional` **branch?**: `string`

Defined in: [cli/src/types.ts:141](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L141)

Git branch to pull from

***

### commit?

> `optional` **commit?**: `string`

Defined in: [cli/src/types.ts:145](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L145)

Git commit hash to pull from

***

### dryRun?

> `optional` **dryRun?**: `boolean`

Defined in: [cli/src/types.ts:139](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L139)

Preview changes without pulling

***

### force?

> `optional` **force?**: `boolean`

Defined in: [cli/src/types.ts:137](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L137)

Force overwrite local files

***

### refresh?

> `optional` **refresh?**: `boolean`

Defined in: [cli/src/types.ts:147](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L147)

Force refresh/re-fetch from remote registry

***

### tag?

> `optional` **tag?**: `string`

Defined in: [cli/src/types.ts:143](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/cli/src/types.ts#L143)

Git tag to pull from