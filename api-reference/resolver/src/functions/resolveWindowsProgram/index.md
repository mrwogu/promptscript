# resolveWindowsProgram()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: resolveWindowsProgram()

> **resolveWindowsProgram**(`name`, `pathValue`, `exists?`): `string` \| `undefined`

Defined in: [resolver/src/git-executable.ts:24](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/git-executable.ts#L24)

The absolute path of a program on Windows, from the fully qualified entries of PATH only.
Windows looks in the child's working directory, the user's checkout, before PATH, so a
committed program would run if the command name were passed as is.

## Parameters

### name

`string`

Name of the program, with or without `.exe` or `.com`

### pathValue

`string` \| `undefined`

### exists?

(`path`) => `boolean`

## Returns

`string` \| `undefined`