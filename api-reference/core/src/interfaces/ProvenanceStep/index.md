# ProvenanceStep

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ProvenanceStep

Defined in: [core/src/types/provenance.ts:39](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L39)

One operation recorded for a resolved value.

## Properties

### action

> `readonly` **action**: [`ProvenanceAction`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProvenanceAction/index.md)

Defined in: [core/src/types/provenance.ts:41](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L41)

***

### alias?

> `readonly` `optional` **alias?**: `string`

Defined in: [core/src/types/provenance.ts:46](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L46)

***

### chain

> `readonly` **chain**: readonly [`ProvenanceLink`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceLink/index.md)[]

Defined in: [core/src/types/provenance.ts:49](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L49)

***

### operation

> `readonly` **operation**: [`ProvenanceOperation`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ProvenanceOperation/index.md)

Defined in: [core/src/types/provenance.ts:40](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L40)

***

### reference?

> `readonly` `optional` **reference?**: `string`

Defined in: [core/src/types/provenance.ts:45](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L45)

***

### removed?

> `readonly` `optional` **removed?**: [`RemovedValue`](https://getpromptscript.dev/api-reference/core/src/interfaces/RemovedValue/index.md)

Defined in: [core/src/types/provenance.ts:48](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L48)

The list item, field or text which a `removed` step took away from this value.

***

### source

> `readonly` **source**: [`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Defined in: [core/src/types/provenance.ts:42](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L42)

***

### strategy?

> `readonly` `optional` **strategy?**: `string`

Defined in: [core/src/types/provenance.ts:43](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L43)

***

### target?

> `readonly` `optional` **target?**: `string`

Defined in: [core/src/types/provenance.ts:44](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L44)

***

### trace?

> `readonly` `optional` **trace?**: [`ProvenanceTrace`](https://getpromptscript.dev/api-reference/core/src/interfaces/ProvenanceTrace/index.md)

Defined in: [core/src/types/provenance.ts:51](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/provenance.ts#L51)

Transitive trace carried by a composition step.