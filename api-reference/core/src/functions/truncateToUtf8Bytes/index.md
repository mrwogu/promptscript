# truncateToUtf8Bytes()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: truncateToUtf8Bytes()

> **truncateToUtf8Bytes**(`text`, `maxBytes`): `string`

Defined in: [core/src/output-plan.ts:469](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/output-plan.ts#L469)

Truncate a string to at most `maxBytes` UTF-8 bytes without splitting a
multi-byte character or UTF-16 surrogate pair.

## Parameters

### text

`string`

### maxBytes

`number`

## Returns

`string`