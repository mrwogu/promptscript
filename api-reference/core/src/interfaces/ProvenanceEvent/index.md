# ProvenanceEvent

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ProvenanceEvent

Defined in: [core/src/types/provenance.ts:85](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L85)

Resolver-provided operation appended to a provenance entry.

## Properties

### action

> `readonly` **action**: [`ProvenanceAction`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProvenanceAction/index.md)

Defined in: [core/src/types/provenance.ts:89](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L89)

***

### alias?

> `readonly` `optional` **alias?**: `string`

Defined in: [core/src/types/provenance.ts:94](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L94)

***

### chain?

> `readonly` `optional` **chain?**: readonly [`ProvenanceLink`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceLink/index.md)[]

Defined in: [core/src/types/provenance.ts:99](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L99)

***

### kind?

> `readonly` `optional` **kind?**: `"value"` \| `"text"` \| `"list"` \| `"field"` \| `"block"` \| `"inline-use"`

Defined in: [core/src/types/provenance.ts:87](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L87)

***

### operation

> `readonly` **operation**: [`ProvenanceOperation`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProvenanceOperation/index.md)

Defined in: [core/src/types/provenance.ts:88](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L88)

***

### path

> `readonly` **path**: `string`

Defined in: [core/src/types/provenance.ts:86](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L86)

***

### reference?

> `readonly` `optional` **reference?**: `string`

Defined in: [core/src/types/provenance.ts:93](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L93)

***

### removed?

> `readonly` `optional` **removed?**: [`RemovedValue`](https://getpromptscript.dev/api-reference/core/src/interfaces/RemovedValue/index.md)

Defined in: [core/src/types/provenance.ts:96](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L96)

The value which a `removed` event took away.

***

### source

> `readonly` **source**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/provenance.ts:90](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L90)

***

### strategy?

> `readonly` `optional` **strategy?**: `string`

Defined in: [core/src/types/provenance.ts:91](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L91)

***

### target?

> `readonly` `optional` **target?**: `string`

Defined in: [core/src/types/provenance.ts:92](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L92)

***

### trace?

> `readonly` `optional` **trace?**: [`ProvenanceTrace`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceTrace/index.md)

Defined in: [core/src/types/provenance.ts:98](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L98)

Transitive trace carried by a composition event.