# TargetConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: TargetConfig

Defined in: [browser-compiler/src/compiler.ts:56](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L56)

Configuration for a single target.

## Properties

### convention?

> `optional` **convention?**: `string`

Defined in: [browser-compiler/src/compiler.ts:62](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L62)

Output convention ('xml', 'markdown', or custom name)

***

### enabled?

> `optional` **enabled?**: `boolean`

Defined in: [browser-compiler/src/compiler.ts:58](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L58)

Whether this target is enabled

***

### excludeAgents?

> `optional` **excludeAgents?**: `string`[]

Defined in: [browser-compiler/src/compiler.ts:77](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L77)

Agent names never emitted for this target

***

### includeAgents?

> `optional` **includeAgents?**: `boolean` \| `string`[]

Defined in: [browser-compiler/src/compiler.ts:75](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L75)

Controls which agents are emitted for this target

***

### includeSkills?

> `optional` **includeSkills?**: `boolean` \| `string`[]

Defined in: [browser-compiler/src/compiler.ts:73](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L73)

Controls which skills are emitted for this target

***

### output?

> `optional` **output?**: `string`

Defined in: [browser-compiler/src/compiler.ts:60](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L60)

Custom output path

***

### rulesMode?

> `optional` **rulesMode?**: [`FactoryRulesMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/FactoryRulesMode/index.md)

Defined in: [browser-compiler/src/compiler.ts:69](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L69)

Factory always-on rules output mode.
Split mode requires Factory's `multifile` or `full` version.

***

### skillBaseDir?

> `optional` **skillBaseDir?**: `string`

Defined in: [browser-compiler/src/compiler.ts:71](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L71)

Custom base directory for generated skill files

***

### version?

> `optional` **version?**: `string`

Defined in: [browser-compiler/src/compiler.ts:64](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/browser-compiler/src/compiler.ts#L64)

Target version or format variant