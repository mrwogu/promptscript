# RemovedValue

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RemovedValue

Defined in: [core/src/types/provenance.ts:29](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L29)

A value which a statement took away.

## Properties

### path

> `readonly` **path**: `string`

Defined in: [core/src/types/provenance.ts:31](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L31)

Path which the value had before the statement.

***

### source

> `readonly` **source**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/provenance.ts:33](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L33)

Place where the value was written.