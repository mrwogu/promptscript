# getGitCommand()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getGitCommand()

> **getGitCommand**(): `string`

Defined in: [resolver/src/git-executable.ts:56](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/git-executable.ts#L56)

The command that runs Git: `git` from PATH, or on Windows its absolute path.

## Returns

`string`

## Throws

ResolveError on Windows when no absolute PATH entry holds Git