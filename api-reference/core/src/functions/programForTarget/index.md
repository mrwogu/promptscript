# programForTarget()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: programForTarget()

> **programForTarget**(`program`, `target`, `clean?`): [`ProgramInput`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramInput/index.md)

Defined in: [core/src/only-for.ts:276](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/only-for.ts#L276)

The program as one target gets it: without the entries which are not for it, and without the
`onlyFor` lists. The input is not changed. A program without a list is returned as it is.

## Parameters

### program

[`ProgramInput`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramInput/index.md)

### target

`string`

### clean?

[`FrontmatterCleaner`](https://getpromptscript.dev/api-reference/core/src/type-aliases/FrontmatterCleaner/index.md) = `...`

Removes `only-for` from the frontmatter of a skill file. It needs a YAML parser,
which this package does not have. Without it the frontmatter stays as it is.

## Returns

[`ProgramInput`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProgramInput/index.md)