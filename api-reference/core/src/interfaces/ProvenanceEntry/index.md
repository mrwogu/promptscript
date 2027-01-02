# ProvenanceEntry

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ProvenanceEntry

Defined in: [core/src/types/provenance.ts:57](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L57)

Provenance for one final block or nested value path.

## Properties

### history

> `readonly` **history**: readonly [`ProvenanceStep`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceStep/index.md)[]

Defined in: [core/src/types/provenance.ts:68](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L68)

Ordered declaration and composition history for the final value.

***

### kind

> `readonly` **kind**: `"value"` \| `"text"` \| `"list"` \| `"field"` \| `"block"` \| `"inline-use"`

Defined in: [core/src/types/provenance.ts:64](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L64)

Kind of final value represented by the path.

***

### path

> `readonly` **path**: `string`

Defined in: [core/src/types/provenance.ts:62](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L62)

Canonical path. Blocks use `block`, fields use `block.field`, and list
entries use `block[0]` or `block.field[0]`.

***

### source

> `readonly` **source**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/provenance.ts:66](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L66)

Source location of the final value declaration.