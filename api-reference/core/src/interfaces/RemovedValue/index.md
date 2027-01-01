# RemovedValue

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RemovedValue

Defined in: [core/src/types/provenance.ts:29](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/provenance.ts#L29)

A value which a statement took away.

## Properties

### path

> `readonly` **path**: `string`

Defined in: [core/src/types/provenance.ts:31](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/provenance.ts#L31)

Path which the value had before the statement.

***

### source

> `readonly` **source**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/provenance.ts:33](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/types/provenance.ts#L33)

Place where the value was written.