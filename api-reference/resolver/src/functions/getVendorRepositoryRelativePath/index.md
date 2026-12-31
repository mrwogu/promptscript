# getVendorRepositoryRelativePath()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getVendorRepositoryRelativePath()

> **getVendorRepositoryRelativePath**(`repoUrl`): `string`

Defined in: [resolver/src/vendor-manifest.ts:176](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/vendor-manifest.ts#L176)

The path of a repository inside the vendor directory: `host/owner/repo`, or
`file/<name>-<hash of the path>` for a `file://` URL without a host.

## Parameters

### repoUrl

`string`

## Returns

`string`

## Throws

Error when the URL has no usable host and path