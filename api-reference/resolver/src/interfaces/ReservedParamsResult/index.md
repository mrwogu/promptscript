# ReservedParamsResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ReservedParamsResult

Defined in: [resolver/src/imports.ts:59](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L59)

Result of extracting reserved parameters from

## Use

arguments.

## Properties

### exclude?

> `optional` **exclude?**: `string`[]

Defined in: [resolver/src/imports.ts:63](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L63)

Block names to exclude (mutually exclusive with only)

***

### excludes?

> `optional` **excludes?**: `string`[]

Defined in: [resolver/src/imports.ts:67](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L67)

Skill names to exclude (mutually exclusive with includes)

***

### includes?

> `optional` **includes?**: `string`[]

Defined in: [resolver/src/imports.ts:65](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L65)

Skill names to include (mutually exclusive with excludes)

***

### only?

> `optional` **only?**: `string`[]

Defined in: [resolver/src/imports.ts:61](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L61)

Block names to include (mutually exclusive with exclude)

***

### remaining

> **remaining**: [`ParamArgument`](https://getpromptscript.dev/api-reference/core/src/interfaces/ParamArgument/index.md)[]

Defined in: [resolver/src/imports.ts:69](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/resolver/src/imports.ts#L69)

Remaining non-reserved parameters for template interpolation