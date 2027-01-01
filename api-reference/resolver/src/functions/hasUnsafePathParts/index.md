# hasUnsafePathParts()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: hasUnsafePathParts()

> **hasUnsafePathParts**(`url`): `boolean`

Defined in: [resolver/src/git-url-utils.ts:209](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/git-url-utils.ts#L209)

Whether a repository URL has a part which could move a path built from it: `.`,
`..`, an empty part, a backslash or a control character, also percent-encoded.

## Parameters

### url

`string`

## Returns

`boolean`