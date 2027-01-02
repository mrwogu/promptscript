# CompilerOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: CompilerOptions

Defined in: [compiler/src/types.ts:175](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L175)

Options for the compiler.

## Properties

### customConventions?

> `optional` **customConventions?**: `Record`\<`string`, [`OutputConvention`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputConvention/index.md)\>

Defined in: [compiler/src/types.ts:183](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L183)

Custom convention definitions

***

### formatters

> **formatters**: (`string` \| [`Formatter`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/Formatter/index.md) \| \{ `config?`: [`TargetConfig`](https://getpromptscript.dev/api-reference/compiler/src/interfaces/TargetConfig/index.md); `name`: `string`; \})[]

Defined in: [compiler/src/types.ts:181](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L181)

Formatters to use (names, instances, or configs)

***

### ignoreHashes?

> `optional` **ignoreHashes?**: `boolean`

Defined in: [compiler/src/types.ts:201](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L201)

Skip reference integrity hash verification

***

### logger?

> `optional` **logger?**: [`Logger`](https://getpromptscript.dev/api-reference/core/src/interfaces/Logger/index.md)

Defined in: [compiler/src/types.ts:193](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L193)

Logger for verbose/debug output

***

### markers?

> `optional` **markers?**: [`MarkerMode`](https://getpromptscript.dev/api-reference/core/src/type-aliases/MarkerMode/index.md)

Defined in: [compiler/src/types.ts:207](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L207)

How generated markdown files are marked (`output.markers` in
promptscript.yaml).

#### Default

```ts
'timestamp'
```

***

### models?

> `optional` **models?**: [`ModelsConfig`](https://getpromptscript.dev/api-reference/core/src/interfaces/ModelsConfig/index.md)

Defined in: [compiler/src/types.ts:191](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L191)

Model catalog settings (`models` in promptscript.yaml). Formatters use
them to map agent models; the validator uses them for PS041. When
`validator.models` is set, both use that instead.

***

### prettier?

> `optional` **prettier?**: [`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)

Defined in: [compiler/src/types.ts:185](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L185)

Prettier formatting options for markdown output

***

### resolver

> **resolver**: [`ResolverOptions`](https://getpromptscript.dev/api-reference/resolver/src/interfaces/ResolverOptions/index.md)

Defined in: [compiler/src/types.ts:177](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L177)

Resolver configuration

***

### skillContent?

> `optional` **skillContent?**: `string`

Defined in: [compiler/src/types.ts:199](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L199)

Content of the PromptScript SKILL.md to inject into compilation output.
When provided (and config doesn't disable it), this content is added
to each formatter's native skill directory.

***

### validator?

> `optional` **validator?**: [`ValidatorConfig`](https://getpromptscript.dev/api-reference/validator/src/interfaces/ValidatorConfig/index.md)

Defined in: [compiler/src/types.ts:179](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L179)

Validator configuration

***

### verbatimMarkdown?

> `optional` **verbatimMarkdown?**: `boolean`

Defined in: [compiler/src/types.ts:212](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/compiler/src/types.ts#L212)

Keep generated markdown as written: formatters skip their Prettier-style
normalization (`formatting.postFormat: false` in promptscript.yaml).