# ConventionRenderer

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: ConventionRenderer

Defined in: [formatters/src/convention-renderer.ts:39](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L39)

Convention renderer for applying output conventions to formatted content.

## Constructors

### Constructor

> **new ConventionRenderer**(`conventionOrOptions?`): `ConventionRenderer`

Defined in: [formatters/src/convention-renderer.ts:44](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L44)

#### Parameters

##### conventionOrOptions?

`string` \| [`OutputConvention`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputConvention/index.md) \| [`ConventionRendererOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/ConventionRendererOptions/index.md) = `'xml'`

#### Returns

`ConventionRenderer`

## Methods

### escapeText()

> **escapeText**(`content`): `string`

Defined in: [formatters/src/convention-renderer.ts:142](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L142)

Escape markdown special characters as `renderSection` does, for text that
is written without a section of its own.

#### Parameters

##### content

`string`

#### Returns

`string`

***

### getConvention()

> **getConvention**(): [`OutputConvention`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputConvention/index.md)

Defined in: [formatters/src/convention-renderer.ts:94](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L94)

Get the current convention.

#### Returns

[`OutputConvention`](https://getpromptscript.dev/api-reference/core/src/interfaces/OutputConvention/index.md)

***

### getPrettierOptions()

> **getPrettierOptions**(): `Required`\<[`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)\>

Defined in: [formatters/src/convention-renderer.ts:87](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L87)

Get the current Prettier options.

#### Returns

`Required`\<[`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)\>

***

### getSectionSeparator()

> **getSectionSeparator**(): `string`

Defined in: [formatters/src/convention-renderer.ts:177](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L177)

Get the section separator based on convention.
Returns '\n\n' (double newline) for all conventions.

#### Returns

`string`

***

### renderCodeBlock()

> **renderCodeBlock**(`code`, `language?`): `string`

Defined in: [formatters/src/convention-renderer.ts:158](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L158)

Render a code block.

#### Parameters

##### code

`string`

##### language?

`string` = `''`

#### Returns

`string`

***

### renderList()

> **renderList**(`items`): `string`

Defined in: [formatters/src/convention-renderer.ts:150](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L150)

Render a list of items.

#### Parameters

##### items

`string`[]

#### Returns

`string`

***

### renderSection()

> **renderSection**(`name`, `content`, `level?`): `string`

Defined in: [formatters/src/convention-renderer.ts:105](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L105)

Render a section with the convention.

#### Parameters

##### name

`string`

Section name (e.g., 'project', 'tech-stack')

##### content

`string`

Section content

##### level?

`number` = `1`

Nesting level (1 = section, 2+ = subsection)

#### Returns

`string`

***

### wrapRoot()

> **wrapRoot**(`content`): `string`

Defined in: [formatters/src/convention-renderer.ts:166](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/convention-renderer.ts#L166)

Wrap content with root wrapper if defined.

#### Parameters

##### content

`string`

#### Returns

`string`