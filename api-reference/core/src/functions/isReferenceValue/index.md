# isReferenceValue()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isReferenceValue()

> **isReferenceValue**(`value`): `boolean`

Defined in: [core/src/mcp-server.ts:125](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/mcp-server.ts#L125)

Whether a value of a server is a reference as a whole, also after a scheme
word. A default, as in `${NAME:-value}`, or any other text beside it is a
literal.

## Parameters

### value

`string`

## Returns

`boolean`