# ConventionRendererOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ConventionRendererOptions

Defined in: [formatters/src/convention-renderer.ts:19](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L19)

Options for creating a ConventionRenderer.

## Properties

### convention?

> `optional` **convention?**: `string` \| [`OutputConvention`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputConvention/index.md)

Defined in: [formatters/src/convention-renderer.ts:23](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L23)

Output convention to use.

***

### prettier?

> `optional` **prettier?**: [`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)

Defined in: [formatters/src/convention-renderer.ts:27](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L27)

Prettier formatting options.

***

### verbatim?

> `optional` **verbatim?**: `boolean`

Defined in: [formatters/src/convention-renderer.ts:33](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L33)

Keep section text as written: skip the escaping done for Prettier
(`formatting.postFormat: false`).

#### Default

```ts
false
```