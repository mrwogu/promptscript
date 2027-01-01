# readReplaceable()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: readReplaceable()

> **readReplaceable**\<`T`\>(`locate`, `read`, `mustSettle?`): `Promise`\<`T`\>

Defined in: [resolver/src/checkout-swap.ts:102](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/checkout-swap.ts#L102)

Read from a folder which another run can replace at any time. During the swap there is no
folder, and after it the replaced one is deleted. So an answer, also an error, counts only
when the same folder was there before and after the read. Else the folder is located again.

## Type Parameters

### T

`T`

## Parameters

### locate

() => `Promise`\<`string`\>

Makes sure that the folder is there, and returns its path

### read

(`folder`) => `Promise`\<`T`\>

Reads from the folder

### mustSettle?

`boolean` = `false`

Fail when the folder is missing or replaced at the last try too, for an
  answer or an error which is wrong for another folder. Else the last one counts.

## Returns

`Promise`\<`T`\>