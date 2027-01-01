# assertLinksStayInRepository()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: assertLinksStayInRepository()

> **assertLinksStayInRepository**(`repository`, `registry?`): `Promise`\<`void`\>

Defined in: [resolver/src/repository-files.ts:586](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/repository-files.ts#L586)

Refuse a checkout which holds a link to a file that may not be read. For readers
which take the whole checkout as a plain folder, so no read of theirs is checked.

## Parameters

### repository

`string`

### registry?

`string`

## Returns

`Promise`\<`void`\>