# WrittenImport

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: WrittenImport

Defined in: [resolver/src/import-targets.ts:4](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/import-targets.ts#L4)

The path of an `@use` or `@inherit`, as the parser gives it.

## Properties

### loc

> `readonly` **loc**: `Readonly`\<`Pick`\<[`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md), `"file"` \| `"line"` \| `"column"`\>\>

Defined in: [resolver/src/import-targets.ts:6](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/import-targets.ts#L6)

***

### raw

> `readonly` **raw**: `string`

Defined in: [resolver/src/import-targets.ts:5](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/import-targets.ts#L5)