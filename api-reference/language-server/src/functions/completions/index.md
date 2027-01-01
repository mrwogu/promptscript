# completions()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: completions()

> **completions**(`document`, `position`, `snippets`): `CompletionItem`[]

Defined in: [language-server/src/completion.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/completion.ts#L26)

What can be written at the position. It reads only the given document, so names of
other files are not offered.

## Parameters

### document

`TextDocument`

### position

`Position`

### snippets

`boolean`

Whether the client can insert snippets

## Returns

`CompletionItem`[]