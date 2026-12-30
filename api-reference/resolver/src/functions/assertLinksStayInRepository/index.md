# assertLinksStayInRepository()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: assertLinksStayInRepository()

> **assertLinksStayInRepository**(`repository`, `registry?`): `Promise`\<`void`\>

Defined in: [resolver/src/repository-files.ts:67](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/repository-files.ts#L67)

Refuse a checkout which holds a link to a file that may not be read. For readers
which take the whole checkout as a plain folder, so no read of theirs is checked.

## Parameters

### repository

`string`

### registry?

`string`

## Returns

`Promise`\<`void`\>