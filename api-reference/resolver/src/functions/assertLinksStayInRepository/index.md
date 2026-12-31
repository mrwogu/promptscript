# assertLinksStayInRepository()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: assertLinksStayInRepository()

> **assertLinksStayInRepository**(`repository`, `registry?`): `Promise`\<`void`\>

Defined in: [resolver/src/repository-files.ts:367](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/repository-files.ts#L367)

Refuse a checkout which holds a link to a file that may not be read. For readers
which take the whole checkout as a plain folder, so no read of theirs is checked.

## Parameters

### repository

`string`

### registry?

`string`

## Returns

`Promise`\<`void`\>