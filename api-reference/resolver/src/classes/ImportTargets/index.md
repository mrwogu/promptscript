# ImportTargets

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: ImportTargets

Defined in: [resolver/src/import-targets.ts:18](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/import-targets.ts#L18)

The files which the imports of one result lead to: the ones which its file writes, and the ones
of the results which it imports. The resolver adds each one when it reads it, so nobody has to
repeat its rules for paths, aliases and versions.

## Constructors

### Constructor

> **new ImportTargets**(): `ImportTargets`

#### Returns

`ImportTargets`

## Methods

### targetOf()

> **targetOf**(`path`): `string` \| `undefined`

Defined in: [resolver/src/import-targets.ts:34](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/import-targets.ts#L34)

The file of an import, or the folder when it imports one. An import which the resolver
did not find has none, and so has a path or a link which it refused. A file which it did not
accept, such as a too large one, is still known. It is a path of this machine, also in the
cache of the registries, so it is for opening the file and not for the text of a message.

#### Parameters

##### path

[`WrittenImport`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/WrittenImport/index.md)

#### Returns

`string` \| `undefined`