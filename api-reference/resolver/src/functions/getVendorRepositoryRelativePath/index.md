# getVendorRepositoryRelativePath()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getVendorRepositoryRelativePath()

> **getVendorRepositoryRelativePath**(`repoUrl`): `string`

Defined in: [resolver/src/vendor-manifest.ts:218](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/vendor-manifest.ts#L218)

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