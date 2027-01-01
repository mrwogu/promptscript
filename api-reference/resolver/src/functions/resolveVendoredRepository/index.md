# resolveVendoredRepository()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: resolveVendoredRepository()

> **resolveVendoredRepository**(`vendorDir`, `repoUrl`, `expectedVersion`, `expectedCommit`, `__namedParameters?`): `Promise`\<`string` \| `null`\>

Defined in: [resolver/src/vendor-manifest.ts:936](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/vendor-manifest.ts#L936)

The folder of a vendored repository, after all checks.

## Parameters

### vendorDir

`string`

### repoUrl

`string`

### expectedVersion

`string`

### expectedCommit

`string` \| `null`

### \_\_namedParameters?

#### onRead?

() => `void`

#### withoutGit?

`boolean` = `false`

## Returns

`Promise`\<`string` \| `null`\>