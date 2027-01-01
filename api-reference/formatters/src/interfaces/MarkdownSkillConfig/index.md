# MarkdownSkillConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MarkdownSkillConfig

Defined in: [formatters/src/markdown-instruction-formatter.ts:36](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L36)

Configuration for a markdown-based skill file.

## Properties

### argumentHint?

> `optional` **argumentHint?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:42](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L42)

Optional argument hint

***

### content

> **content**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:44](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L44)

Skill content/instructions

***

### description

> **description**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:40](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L40)

Description

***

### examples?

> `optional` **examples?**: `SkillExample`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:58](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L58)

Pre-extracted examples from the skill's nested examples property

***

### license?

> `optional` **license?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:56](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L56)

License identifier from SKILL.md frontmatter

***

### name

> **name**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:38](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L38)

Skill name

***

### outputDir?

> `optional` **outputDir?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:63](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L63)

Relative output directory underneath the target's skill folder.
Overrides the default `<dotDir>/skills/<name>` layout when provided.

***

### rawFrontmatter?

> `optional` **rawFrontmatter?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:54](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L54)

Raw frontmatter from source SKILL.md for pass-through

***

### resources?

> `optional` **resources?**: `object`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:46](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/formatters/src/markdown-instruction-formatter.ts#L46)

Resource files to copy alongside the skill file

#### content

> **content**: `string`

#### executable?

> `optional` **executable?**: `boolean`

#### modeAdvisory?

> `optional` **modeAdvisory?**: `boolean`

#### origin?

> `optional` **origin?**: `string`

#### relativePath

> **relativePath**: `string`