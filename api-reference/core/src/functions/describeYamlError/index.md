# describeYamlError()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: describeYamlError()

> **describeYamlError**(`error`, `place?`): `string`

Defined in: [core/src/utils/yaml-reason.ts:111](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/utils/yaml-reason.ts#L111)

The reason of a YAML error or warning and its place, without the quoted source.

## Parameters

### error

`unknown`

### place?

`string`

Used when the error has no position of its own.

## Returns

`string`