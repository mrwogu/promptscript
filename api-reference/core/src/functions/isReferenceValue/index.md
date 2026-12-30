# isReferenceValue()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: isReferenceValue()

> **isReferenceValue**(`value`): `boolean`

Defined in: [core/src/mcp-server.ts:125](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/mcp-server.ts#L125)

Whether a value of a server is a reference as a whole, also after a scheme
word. A default, as in `${NAME:-value}`, or any other text beside it is a
literal.

## Parameters

### value

`string`

## Returns

`boolean`