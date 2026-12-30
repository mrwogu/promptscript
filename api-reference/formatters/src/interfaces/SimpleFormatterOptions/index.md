# SimpleFormatterOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: SimpleFormatterOptions

Defined in: [formatters/src/create-simple-formatter.ts:29](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L29)

Options for creating a simple markdown formatter via the factory.

These options are the only things that vary across the
tier-1/2/3 formatters that have no method overrides.

## Properties

### description

> **description**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:35](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L35)

Human-readable description (e.g. 'Windsurf rules (Markdown)')

***

### dotDir

> **dotDir**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:39](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L39)

Dot directory for skills/commands/agents (e.g. '.windsurf')

***

### hasAgents?

> `optional` **hasAgents?**: `boolean`

Defined in: [formatters/src/create-simple-formatter.ts:41](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L41)

Whether this formatter supports agents (default: false)

***

### hasCommands?

> `optional` **hasCommands?**: `boolean`

Defined in: [formatters/src/create-simple-formatter.ts:43](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L43)

Whether this formatter supports commands (default: false)

***

### hasSkills?

> `optional` **hasSkills?**: `boolean`

Defined in: [formatters/src/create-simple-formatter.ts:45](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L45)

Whether this formatter supports skills (default: true)

***

### mainFileHeader

> **mainFileHeader**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:37](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L37)

Header rendered at top of main file (e.g. '# Project Rules')

***

### mcpConfigFormat?

> `optional` **mcpConfigFormat?**: `"json"` \| `"toml"`

Defined in: [formatters/src/create-simple-formatter.ts:55](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L55)

MCP config format (default: 'json')

***

### mcpConfigPath?

> `optional` **mcpConfigPath?**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:53](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L53)

MCP config file path. If set,

#### Mcp Servers

block is emitted to this path.

***

### name

> **name**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:31](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L31)

Formatter identifier (e.g. 'windsurf', 'kode')

***

### outputPath

> **outputPath**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:33](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L33)

Default output file path (e.g. '.windsurf/rules/project.md')

***

### sharedFileRank?

> `optional` **sharedFileRank?**: [`SharedFileRank`](https://getpromptscript.dev/api-reference/core/src/type-aliases/SharedFileRank/index.md)

Defined in: [formatters/src/create-simple-formatter.ts:59](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L59)

Which file wins on a path shared with another target, see `Formatter`

***

### skillFileName?

> `optional` **skillFileName?**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:49](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L49)

Skill file name (default: 'SKILL.md')

***

### skillsDir?

> `optional` **skillsDir?**: `string`

Defined in: [formatters/src/create-simple-formatter.ts:51](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L51)

Skill directory override (default: `<dotDir>/skills`)

***

### skillsInMultifile?

> `optional` **skillsInMultifile?**: `boolean`

Defined in: [formatters/src/create-simple-formatter.ts:47](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L47)

Whether multifile mode emits skill files (default: false, skills stay full-mode-only)

***

### unsupportedBlocks?

> `optional` **unsupportedBlocks?**: readonly `string`[]

Defined in: [formatters/src/create-simple-formatter.ts:57](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/formatters/src/create-simple-formatter.ts#L57)

PromptScript blocks that this target omits with compatibility warnings.