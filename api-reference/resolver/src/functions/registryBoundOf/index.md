# registryBoundOf()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: registryBoundOf()

> **registryBoundOf**(`file`, `registry`, `projectRoot`): `string` \| `undefined`

Defined in: [resolver/src/repository-files.ts:254](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/repository-files.ts#L254)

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