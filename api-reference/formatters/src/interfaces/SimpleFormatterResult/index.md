# SimpleFormatterResult

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SimpleFormatterResult

Defined in: [formatters/src/create-simple-formatter.ts:66](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/formatters/src/create-simple-formatter.ts#L66)

Return type from the factory: the class itself (with static
`getSupportedVersions()`) plus the pre-built VERSIONS constant.

## Properties

### Formatter

> **Formatter**: \{new (): [`MarkdownInstructionFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/MarkdownInstructionFormatter/index.md); `getSupportedVersions`(): [`SimpleFormatterVersions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/SimpleFormatterVersions/index.md); \}

Defined in: [formatters/src/create-simple-formatter.ts:68](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/formatters/src/create-simple-formatter.ts#L68)

Concrete formatter class (instantiable via `new`)

#### Returns

[`MarkdownInstructionFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/MarkdownInstructionFormatter/index.md)

#### getSupportedVersions()

> **getSupportedVersions**(): [`SimpleFormatterVersions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/SimpleFormatterVersions/index.md)

##### Returns

[`SimpleFormatterVersions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/SimpleFormatterVersions/index.md)

***

### VERSIONS

> **VERSIONS**: [`SimpleFormatterVersions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/SimpleFormatterVersions/index.md)

Defined in: [formatters/src/create-simple-formatter.ts:73](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/formatters/src/create-simple-formatter.ts#L73)

Pre-built version map, exported as `<NAME>_VERSIONS`