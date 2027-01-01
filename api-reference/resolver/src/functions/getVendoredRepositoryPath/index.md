# getVendoredRepositoryPath()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getVendoredRepositoryPath()

> **getVendoredRepositoryPath**(`manifest`, `repoUrl`): `string`

Defined in: [resolver/src/vendor-manifest.ts:242](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/vendor-manifest.ts#L242)

The path at which a vendor directory has a repository. It is the one of
`getVendorRepositoryRelativePath`, or the old one when the manifest names it: up to 2.0.2 a
repository of any depth was at `host/<path>`.

## Parameters

### manifest

[`VendorManifest`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/VendorManifest/index.md) \| `null`

Manifest of the vendor directory, `null` when it has none

### repoUrl

`string`

## Returns

`string`

## Throws

Error when the URL has no usable host and path