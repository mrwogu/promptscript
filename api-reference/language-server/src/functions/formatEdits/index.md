# formatEdits()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: formatEdits()

> **formatEdits**(`text`, `fileName`): `Formatting`

Defined in: [language-server/src/format.ts:31](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/format.ts#L31)

The edits which give the canonical form of a file, with the safety check of
`prs fmt`. A file which cannot be formatted safely gets no edit.

## Parameters

### text

`string`

### fileName

`string`

## Returns

`Formatting`