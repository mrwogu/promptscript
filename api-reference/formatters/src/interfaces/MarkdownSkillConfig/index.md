# MarkdownSkillConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MarkdownSkillConfig

Defined in: [formatters/src/markdown-instruction-formatter.ts:35](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L35)

Configuration for a markdown-based skill file.

## Properties

### argumentHint?

> `optional` **argumentHint?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:41](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L41)

Optional argument hint

***

### content

> **content**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:43](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L43)

Skill content/instructions

***

### description

> **description**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:39](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L39)

Description

***

### examples?

> `optional` **examples?**: `SkillExample`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:57](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L57)

Pre-extracted examples from the skill's nested examples property

***

### license?

> `optional` **license?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:55](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L55)

License identifier from SKILL.md frontmatter

***

### name

> **name**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:37](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L37)

Skill name

***

### outputDir?

> `optional` **outputDir?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:62](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L62)

Relative output directory underneath the target's skill folder.
Overrides the default `<dotDir>/skills/<name>` layout when provided.

***

### rawFrontmatter?

> `optional` **rawFrontmatter?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:53](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L53)

Raw frontmatter from source SKILL.md for pass-through

***

### resources?

> `optional` **resources?**: `object`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:45](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/markdown-instruction-formatter.ts#L45)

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