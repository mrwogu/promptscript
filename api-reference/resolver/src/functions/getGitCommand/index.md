# getGitCommand()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getGitCommand()

> **getGitCommand**(): `string`

Defined in: [resolver/src/git-executable.ts:56](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-executable.ts#L56)

The command that runs Git: `git` from PATH, or on Windows its absolute path.

## Returns

`string`

## Throws

ResolveError on Windows when no absolute PATH entry holds Git