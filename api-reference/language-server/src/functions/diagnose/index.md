# diagnose()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: diagnose()

> **diagnose**(`text`, `fileName`): `Diagnostic`[]

Defined in: [language-server/src/diagnostics.ts:84](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/diagnostics.ts#L84)

The diagnostics of one file, from its text alone. A text with syntax errors
gives only those, because the rules would report the holes of the tree.

## Parameters

### text

`string`

Content of the file

### fileName

`string`

Path or name of the file, for locations and the entry file check

## Returns

`Diagnostic`[]