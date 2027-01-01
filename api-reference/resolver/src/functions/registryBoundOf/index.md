# registryBoundOf()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: registryBoundOf()

> **registryBoundOf**(`file`, `registry`, `projectRoot`): `string` \| `undefined`

Defined in: [resolver/src/repository-files.ts:472](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/repository-files.ts#L472)

The folder which an import of a registry file may not leave, when the file is one and
has such a bound. A registry folder is bounded by itself. A plain folder inside the
project has no bound here, since the loader keeps every relative import in the project.

## Parameters

### file

`string`

### registry

`string`

### projectRoot

`string`

## Returns

`string` \| `undefined`