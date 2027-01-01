# getVendorRepositoryRelativePath()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getVendorRepositoryRelativePath()

> **getVendorRepositoryRelativePath**(`repoUrl`): `string`

Defined in: [resolver/src/vendor-manifest.ts:218](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/vendor-manifest.ts#L218)

The path of a repository inside the vendor directory: `host/owner/repo`,
`file/<name>-<hash of the path>` for a `file://` URL without a host, or
`_nested/<name>-<hash of the address>` for a repository of another depth.

## Parameters

### repoUrl

`string`

## Returns

`string`

## Throws

Error when the URL has no usable host and path