# loadVendorManifest()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: loadVendorManifest()

> **loadVendorManifest**(`vendorDir`): `Promise`\<[`VendorManifest`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/VendorManifest/index.md) \| `null`\>

Defined in: [resolver/src/vendor-manifest.ts:864](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/vendor-manifest.ts#L864)

The manifest of a vendor folder, or `null` without one. One call of an editor reads it once.

## Parameters

### vendorDir

`string`

## Returns

`Promise`\<[`VendorManifest`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/VendorManifest/index.md) \| `null`\>