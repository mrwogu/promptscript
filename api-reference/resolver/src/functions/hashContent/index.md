# hashContent()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: hashContent()

> **hashContent**(`content`): `string`

Defined in: [resolver/src/reference-hasher.ts:10](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/reference-hasher.ts#L10)

Compute SHA-256 hash of in-memory content.
Returns SRI-format string: "sha256-<hex>"

## Parameters

### content

`Buffer`

## Returns

`string`