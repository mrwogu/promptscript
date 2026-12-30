# MarkdownSkillConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: MarkdownSkillConfig

Defined in: [formatters/src/markdown-instruction-formatter.ts:35](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L35)

Configuration for a markdown-based skill file.

## Properties

### argumentHint?

> `optional` **argumentHint?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:41](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L41)

Optional argument hint

***

### content

> **content**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:43](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L43)

Skill content/instructions

***

### description

> **description**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:39](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L39)

Description

***

### examples?

> `optional` **examples?**: `SkillExample`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:56](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L56)

Pre-extracted examples from the skill's nested examples property

***

### license?

> `optional` **license?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:54](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L54)

License identifier from SKILL.md frontmatter

***

### name

> **name**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:37](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L37)

Skill name

***

### outputDir?

> `optional` **outputDir?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:61](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L61)

Relative output directory underneath the target's skill folder.
Overrides the default `<dotDir>/skills/<name>` layout when provided.

***

### rawFrontmatter?

> `optional` **rawFrontmatter?**: `string`

Defined in: [formatters/src/markdown-instruction-formatter.ts:52](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L52)

Raw frontmatter from source SKILL.md for pass-through

***

### resources?

> `optional` **resources?**: `object`[]

Defined in: [formatters/src/markdown-instruction-formatter.ts:45](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/markdown-instruction-formatter.ts#L45)

Resource files to copy alongside the skill file

#### content

> **content**: `string`

#### executable?

> `optional` **executable?**: `boolean`

#### origin?

> `optional` **origin?**: `string`

#### relativePath

> **relativePath**: `string`