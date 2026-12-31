# CursorFormatter

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: CursorFormatter

Defined in: [formatters/src/formatters/cursor.ts:150](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L150)

Formatter for Cursor rules and commands.

Supports four versions:
- **modern** (default): `.cursor/rules/project.mdc` with YAML frontmatter
  + `.cursor/commands/*.md` for multi-line shortcuts
- **multifile**: Multiple MDC files with glob-based targeting + commands
- **legacy**: `.cursorrules` plain text (deprecated, no commands)
- **agents-md**: Plain markdown at `AGENTS.md` (Cursor 2.4+) — no frontmatter

## Slash Commands (Cursor 1.6+)

Multi-line `@shortcuts` are automatically converted to executable
slash commands in `.cursor/commands/`:

```promptscript
@shortcuts {
  // Single-line → stays in rules as documentation
  "/review": "Review code quality"

  // Multi-line → becomes .cursor/commands/test.md
  "/test": \"""
    Write unit tests using:
    - Vitest as the test runner
    - AAA pattern
  \"""
}
```

## Example

```yaml
# Modern format (default)
targets:
  - cursor

# Legacy format for older Cursor versions
targets:
  - cursor:
      version: legacy
```

## See

 - https://cursor.com/docs/context/rules
 - https://cursor.com/changelog/1-6

## Extends

- [`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md)

## Constructors

### Constructor

> **new CursorFormatter**(): `CursorFormatter`

#### Returns

`CursorFormatter`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`constructor`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#constructor)

## Properties

### defaultConvention

> `readonly` **defaultConvention**: `"markdown"` = `'markdown'`

Defined in: [formatters/src/formatters/cursor.ts:154](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L154)

Default convention for this formatter

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`defaultConvention`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#defaultconvention)

***

### description

> `readonly` **description**: `"Cursor rules (MDC with frontmatter)"` = `'Cursor rules (MDC with frontmatter)'`

Defined in: [formatters/src/formatters/cursor.ts:153](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L153)

Human-readable description

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`description`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#description)

***

### name

> `readonly` **name**: `"cursor"` = `'cursor'`

Defined in: [formatters/src/formatters/cursor.ts:151](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L151)

Unique formatter identifier

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`name`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#name)

***

### outputPath

> `readonly` **outputPath**: `".cursor/rules/project.mdc"` = `CURSOR_VERSIONS.modern.outputPath`

Defined in: [formatters/src/formatters/cursor.ts:152](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L152)

Default output file path

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`outputPath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#outputpath)

***

### sharedFileRank

> `readonly` **sharedFileRank**: `3` = `3`

Defined in: [formatters/src/formatters/cursor.ts:156](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L156)

Some entries of `@standards` and the project name are not in it

***

### standardsExtractor

> `protected` `readonly` **standardsExtractor**: `StandardsExtractor`

Defined in: [formatters/src/base-formatter.ts:205](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L205)

Shared standards extractor for consistent extraction across all formatters.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`standardsExtractor`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#standardsextractor)

***

### CONTEXT\_RENDERED\_KEYS

> `protected` `readonly` `static` **CONTEXT\_RENDERED\_KEYS**: `ReadonlySet`\<`string`\>

Defined in: [formatters/src/base-formatter.ts:603](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L603)

`@context` keys that already have a dedicated rendering path. Anything
outside this set is generic and must be surfaced by the context section.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`CONTEXT_RENDERED_KEYS`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#context_rendered_keys)

## Methods

### appendGenericStandardItems()

> `protected` **appendGenericStandardItems**(`items`, `props`, `knownKeys`): `void`

Defined in: [formatters/src/base-formatter.ts:730](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L730)

Append generic `Label: value` items for standards keys not handled by
the known-key rendering in a section method. Keeps custom

#### Parameters

##### items

`string`[]

##### props

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

##### knownKeys

`ReadonlySet`\<`string`\>

#### Returns

`void`

#### Standards

keys (git/config/documentation/diagrams) visible in monolith output.
Skips null/undefined/false; renders bare labels for true.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`appendGenericStandardItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#appendgenericstandarditems)

***

### codeStandardsBody()

> `protected` **codeStandardsBody**(`ast`, `standards`, `renderer`): `string`

Defined in: [formatters/src/base-formatter.ts:890](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L890)

The code standards section: the free text, then a list of every key.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### standards

[`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

##### renderer

[`ConventionRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/ConventionRenderer/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`codeStandardsBody`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#codestandardsbody)

***

### commitLink()

> `protected` **commitLink**(`reference`): `object`

Defined in: [formatters/src/base-formatter.ts:751](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L751)

The link for a commit format. A declared reference is the target only when
it reads as a URL or a path; `linked` is false for any other text.

#### Parameters

##### reference

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md) \| `undefined`

#### Returns

`object`

##### linked

> **linked**: `boolean`

##### url

> **url**: `string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`commitLink`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#commitlink)

***

### contextArchitectureProperty()

> `protected` **contextArchitectureProperty**(`ast`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:631](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L631)

Read the `architecture` property of `@context`. Used as a fallback for
sources that declare architecture as a property rather than as an
`## Architecture` heading inside the block text.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`contextArchitectureProperty`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#contextarchitectureproperty)

***

### contextPropertyItems()

> `protected` **contextPropertyItems**(`ast`, `alsoRenderedKeys?`): `string`[]

Defined in: [formatters/src/base-formatter.ts:644](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L644)

Render `@context` properties that no dedicated section consumes as
`Label: value` items, so structured context is never silently dropped.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### alsoRenderedKeys?

readonly `string`[] = `[]`

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`contextPropertyItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#contextpropertyitems)

***

### contextTextConsumedByProject()

> `protected` **contextTextConsumedByProject**(`ast`): `boolean`

Defined in: [formatters/src/base-formatter.ts:589](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L589)

Whether the `@context` block's text is consumed by the project/intro
fallback. Must mirror the project() and intro() consumption conditions
exactly, otherwise the context section would either duplicate the text
(predicate too narrow) or drop it entirely (predicate too wide).

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`boolean`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`contextTextConsumedByProject`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#contexttextconsumedbyproject)

***

### createRenderer()

> `protected` **createRenderer**(`options?`): [`ConventionRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/ConventionRenderer/index.md)

Defined in: [formatters/src/base-formatter.ts:211](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L211)

Create a convention renderer for this formatter.
Uses the provided convention from options or falls back to the default.

#### Parameters

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

[`ConventionRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/ConventionRenderer/index.md)

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`createRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#createrenderer)

***

### dedent()

> `protected` **dedent**(`text`): `string`

Defined in: [formatters/src/base-formatter.ts:1452](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1452)

Remove the common indentation of all lines and trim the text. The first
line counts too, so the indentation below it is kept.

#### Parameters

##### text

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`dedent`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#dedent)

***

### descriptionText()

> `protected` **descriptionText**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:562](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L562)

Convert a description to text. It is prose, also when it starts with an indent.

#### Parameters

##### value

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`descriptionText`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#descriptiontext)

***

### diagramFieldItems()

> `protected` **diagramFieldItems**(`diagrams`): `string`[]

Defined in: [formatters/src/base-formatter.ts:859](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L859)

@standards.diagrams as `Label: value` items.

#### Parameters

##### diagrams

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`diagramFieldItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#diagramfielditems)

***

### diagramGuideItems()

> `protected` **diagramGuideItems**(`diagrams`): `string`[]

Defined in: [formatters/src/base-formatter.ts:834](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L834)

@standards.diagrams as guidelines with an example (GitHub, Antigravity).

#### Parameters

##### diagrams

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`diagramGuideItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#diagramguideitems)

***

### documentationItem()

> `protected` **documentationItem**(`value`, `defaultText`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:715](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L715)

Resolve a documentation-standard entry that accepts either a boolean flag
or author-supplied prose. A string value is authoritative and replaces the
target's default phrasing, so authored text is never silently discarded.

#### Parameters

##### value

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md) \| `undefined`

##### defaultText

`string`

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`documentationItem`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#documentationitem)

***

### documentationItems()

> `protected` **documentationItems**(`documentation`, `defaults`): `string`[]

Defined in: [formatters/src/base-formatter.ts:875](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L875)

@standards.documentation items. `defaults` are the texts of the three
flags: verifyBefore, verifyAfter and codeExamples.

#### Parameters

##### documentation

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

##### defaults

readonly \[`string`, `string`, `string`\]

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`documentationItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#documentationitems)

***

### escapeMarkdown()

> `protected` **escapeMarkdown**(`text`): `string`

Defined in: [formatters/src/base-formatter.ts:539](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L539)

Escape Markdown text outside code, unless the text is kept as written.

#### Parameters

##### text

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`escapeMarkdown`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#escapemarkdown)

***

### extractContextTechStackItems()

> `protected` **extractContextTechStackItems**(`props`): `string`[]

Defined in: [formatters/src/base-formatter.ts:677](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L677)

Collect `@context` tech-stack entries from every supported shape:
an explicit `techStack` list plus the `languages`/`runtime`/`monorepo`
properties.

#### Parameters

##### props

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractContextTechStackItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractcontexttechstackitems)

***

### extractExamples()

> `protected` **extractExamples**(`ast`): `SkillExample`[]

Defined in: [formatters/src/base-formatter.ts:1604](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1604)

Extract examples from the

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`SkillExample`[]

#### Examples

block.
Returns an array of example definitions with name, input, output, and optional description.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractExamples`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractexamples)

***

### extractSectionWithCodeBlock()

> `protected` **extractSectionWithCodeBlock**(`text`, `header`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:962](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L962)

The text from a header to the end of the first backtick code block behind it. A block
in a list takes the rest of the list with it, which would not be a list on
its own. A header or a fence inside a code block is code.

#### Parameters

##### text

`string`

##### header

`string`

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractSectionWithCodeBlock`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractsectionwithcodeblock)

***

### extractSkillExamples()

> `protected` **extractSkillExamples**(`skillProps`): `SkillExample`[]

Defined in: [formatters/src/base-formatter.ts:1615](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1615)

Extract examples from a skill's nested examples property.
Returns the same shape as extractExamples.

#### Parameters

##### skillProps

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`SkillExample`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractSkillExamples`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractskillexamples)

***

### extractSkillResources()

> `protected` **extractSkillResources**(`resources`): `object`[] \| `undefined`

Defined in: [formatters/src/base-formatter.ts:1933](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1933)

Read resolved skill resources from the

#### Parameters

##### resources

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md) \| `undefined`

#### Returns

`object`[] \| `undefined`

#### Skills

block.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractSkillResources`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractskillresources)

***

### extractSkills()

> `protected` **extractSkills**(`ast`, `options?`): `SkillFileConfig`[]

Defined in: [formatters/src/base-formatter.ts:1947](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1947)

Extract skills from the

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`SkillFileConfig`[]

#### Skills

block, skipping unsafe names and skills
excluded by the target's skill filter.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractSkills`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extractskills)

***

### extractText()

> `protected` **extractText**(`content`): `string`

Defined in: [formatters/src/base-formatter.ts:306](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L306)

Extract text from block content.

#### Parameters

##### content

[`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`extractText`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#extracttext)

***

### findBlock()

> `protected` **findBlock**(`ast`, `name`): [`Block`](https://getpromptscript.dev/api-reference/core/src/interfaces/Block/index.md) \| `undefined`

Defined in: [formatters/src/base-formatter.ts:299](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L299)

Find a block by name, ignoring internal blocks (starting with __).

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### name

`string`

#### Returns

[`Block`](https://getpromptscript.dev/api-reference/core/src/interfaces/Block/index.md) \| `undefined`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`findBlock`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#findblock)

***

### format()

> **format**(`input`, `options?`): [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

Defined in: [formatters/src/formatters/cursor.ts:181](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L181)

Transform AST to target format

#### Parameters

##### input

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

[`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`format`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#format)

***

### formatArray()

> `protected` **formatArray**(`arr`): `string`

Defined in: [formatters/src/base-formatter.ts:432](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L432)

Format an array as comma-separated string.

#### Parameters

##### arr

`unknown`[]

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`formatArray`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#formatarray)

***

### formatCanonical()

> **formatCanonical**(`ast`, `options?`): [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

Defined in: [formatters/src/base-formatter.ts:184](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L184)

Canonical entry point for legacy implementations.

Subclasses can override this method to consume ordered canonical entries
directly. Until then, keep the compatibility projection isolated here.

#### Parameters

##### ast

[`CanonicalProgram`](https://getpromptscript.dev/api-reference/core/src/interfaces/CanonicalProgram/index.md)

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

[`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`formatCanonical`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#formatcanonical)

***

### formatStandardsList()

> `protected` **formatStandardsList**(`items`): `string`[]

Defined in: [formatters/src/base-formatter.ts:424](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L424)

Format standards list from array of values (pass-through).
Returns array of strings for rendering as bullet list.

#### Parameters

##### items

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`formatStandardsList`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#formatstandardslist)

***

### generateSkillFile()

> `protected` **generateSkillFile**(`config`, `options?`): [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md) \| `null`

Defined in: [formatters/src/base-formatter.ts:1979](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1979)

Render a skill file at the target's skill base path.
Returns null when the target declares no skill support.

#### Parameters

##### config

`SkillFileConfig`

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

[`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md) \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`generateSkillFile`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#generateskillfile)

***

### getArrayElements()

> `protected` **getArrayElements**(`content`, `textEntry?`): [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

Defined in: [formatters/src/base-formatter.ts:456](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L456)

Extract array elements from block content.

#### Parameters

##### content

[`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

##### textEntry?

(`line`) => `string`

#### Returns

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getArrayElements`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getarrayelements)

***

### getBlockArrayElements()

> `protected` **getBlockArrayElements**(`block`, `textEntry?`): [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

Defined in: [formatters/src/base-formatter.ts:478](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L478)

#### Parameters

##### block

[`Block`](https://getpromptscript.dev/api-reference/core/src/interfaces/Block/index.md)

##### textEntry?

(`line`) => `string`

#### Returns

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getBlockArrayElements`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getblockarrayelements)

***

### getDotDir()

> **getDotDir**(): `string` \| `null`

Defined in: [formatters/src/formatters/cursor.ts:169](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L169)

Dot directory of the target, by default the parent of a `<dir>/skills`
skill base path, or null when there is none.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getDotDir`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getdotdir)

***

### getMetaField()

> `protected` **getMetaField**(`ast`, `key`): `string` \| `undefined`

Defined in: [formatters/src/base-formatter.ts:446](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L446)

Get meta field value as string.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### key

`string`

#### Returns

`string` \| `undefined`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getMetaField`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getmetafield)

***

### getNativeAgentName()

> `protected` **getNativeAgentName**(`ast`, `name`): `string`

Defined in: [formatters/src/base-formatter.ts:1790](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1790)

Return the deterministic native identifier for one agent.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### name

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getNativeAgentName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getnativeagentname)

***

### getNativeAgentNameMap()

> `protected` **getNativeAgentNameMap**(`ast`): `ReadonlyMap`\<`string`, `string`\>

Defined in: [formatters/src/base-formatter.ts:1780](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1780)

Map all agent names consistently for a target's native files.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`ReadonlyMap`\<`string`, `string`\>

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getNativeAgentNameMap`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getnativeagentnamemap)

***

### getOutputPath()

> `protected` **getOutputPath**(`options?`): `string`

Defined in: [formatters/src/base-formatter.ts:292](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L292)

Get the output path, respecting options override.

#### Parameters

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getOutputPath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getoutputpath)

***

### getPrettierOptions()

> `protected` **getPrettierOptions**(`options?`): `Required`\<[`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)\>

Defined in: [formatters/src/base-formatter.ts:223](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L223)

Get resolved Prettier options, merging provided options with defaults.

#### Parameters

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`Required`\<[`PrettierMarkdownOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/PrettierMarkdownOptions/index.md)\>

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getPrettierOptions`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getprettieroptions)

***

### getProp()

> `protected` **getProp**(`content`, `key`): [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md) \| `undefined`

Defined in: [formatters/src/base-formatter.ts:395](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L395)

Get a specific property from block content.

#### Parameters

##### content

[`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

##### key

`string`

#### Returns

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md) \| `undefined`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getProp`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getprop)

***

### getProps()

> `protected` **getProps**(`content`): `Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

Defined in: [formatters/src/base-formatter.ts:409](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L409)

Get all properties from block content.

#### Parameters

##### content

[`BlockContent`](https://getpromptscript.dev/api-reference/core/src/type-aliases/BlockContent/index.md)

#### Returns

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getProps`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getprops)

***

### getSkillBasePath()

> **getSkillBasePath**(): `string` \| `null`

Defined in: [formatters/src/formatters/cursor.ts:173](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L173)

Base path for skills, or null if formatter has no skill support.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getSkillBasePath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getskillbasepath)

***

### getSkillFileName()

> **getSkillFileName**(): `string` \| `null`

Defined in: [formatters/src/formatters/cursor.ts:177](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L177)

Skill file name, or null if formatter has no skill support.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getSkillFileName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getskillfilename)

***

### gitFieldItems()

> `protected` **gitFieldItems**(`git`): `string`[]

Defined in: [formatters/src/base-formatter.ts:817](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L817)

@standards.git as `Label: value` items.

#### Parameters

##### git

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`gitFieldItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#gitfielditems)

***

### humanizeLabel()

> `protected` **humanizeLabel**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:948](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L948)

Convert a camelCase/kebab-case key into a human-readable label.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`humanizeLabel`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#humanizelabel)

***

### introduce()

> `protected` **introduce**(`intro`, `content`): `string`

Defined in: [formatters/src/base-formatter.ts:1074](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1074)

Indented code needs a blank line below the text which introduces it. So does a
marker alone on its line, or it would underline the text as a heading.

#### Parameters

##### intro

`string`

##### content

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`introduce`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#introduce)

***

### isSafeAgentName()

> `protected` **isSafeAgentName**(`name`): `boolean`

Defined in: [formatters/src/base-formatter.ts:1773](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1773)

Check if an agent name is safe for use in file paths.

#### Parameters

##### name

`string`

#### Returns

`boolean`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`isSafeAgentName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#issafeagentname)

***

### isSafeName()

> `protected` **isSafeName**(`name`): `boolean`

Defined in: [formatters/src/base-formatter.ts:1759](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1759)

Check if a name is safe for use in file paths.
Rejects path traversal sequences and path separators.

#### Parameters

##### name

`string`

#### Returns

`boolean`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`isSafeName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#issafename)

***

### isSafeSkillName()

> `protected` **isSafeSkillName**(`name`): `boolean`

Defined in: [formatters/src/base-formatter.ts:1766](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1766)

Check if a skill name is safe for use in file paths.

#### Parameters

##### name

`string`

#### Returns

`boolean`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`isSafeSkillName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#issafeskillname)

***

### knowledgeFields()

> `protected` **knowledgeFields**(`ast`, `textSection`): \{ `items`: `string`[]; `title?`: `string`; \} \| `null`

Defined in: [formatters/src/base-formatter.ts:334](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L334)

Keys and list entries of `@knowledge`, which its free text does not hold.
They get a Knowledge title, unless the text above already opened one that
the source declared.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### textSection

`string` \| `null`

#### Returns

\{ `items`: `string`[]; `title?`: `string`; \} \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`knowledgeFields`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#knowledgefields)

***

### knowledgeRemainder()

> `protected` **knowledgeRemainder**(`ast`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:928](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L928)

The

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`string` \| `null`

#### Knowledge

text that commands() and postWork() did not render.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`knowledgeRemainder`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#knowledgeremainder)

***

### knowledgeSection()

> `protected` **knowledgeSection**(`text`, `header`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:1056](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1056)

The section of `header` in @knowledge, which is rendered on its own when it
holds a code block. Otherwise it is null and the other text keeps it.

#### Parameters

##### text

`string`

##### header

`string`

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`knowledgeSection`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#knowledgesection)

***

### knowledgeSections()

> `protected` **knowledgeSections**(`text`, `fields`, `render`): `string`[]

Defined in: [formatters/src/base-formatter.ts:362](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L362)

The

#### Parameters

##### text

`string` \| `null`

##### fields

\{ `items`: `string`[]; `title?`: `string`; \} \| `null`

##### render

(`fields`) => `string`

#### Returns

`string`[]

#### Knowledge

text section and its fields, in output order. Under a
declared title the fields come first, so no subsection of the text takes
them.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`knowledgeSections`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#knowledgesections)

***

### linkedGitItems()

> `protected` **linkedGitItems**(`git`): `string`[]

Defined in: [formatters/src/base-formatter.ts:772](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L772)

@standards.git as the items that link the commit format (GitHub,
Antigravity).

#### Parameters

##### git

`Record`\<`string`, [`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)\>

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`linkedGitItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#linkedgititems)

***

### markdownList()

> `protected` **markdownList**(`items`): `string`

Defined in: [formatters/src/base-formatter.ts:534](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L534)

A dash list with its Markdown escaped, unless the text is kept as written.

#### Parameters

##### items

readonly `string`[]

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`markdownList`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#markdownlist)

***

### mergeRequiredSkillFrontmatter()

> `protected` **mergeRequiredSkillFrontmatter**(`rawFrontmatter`, `name`, `description`): `string`

Defined in: [formatters/src/base-formatter.ts:1902](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1902)

Preserve raw skill frontmatter while supplying mandatory skill fields.

#### Parameters

##### rawFrontmatter

`string`

##### name

`string`

##### description

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`mergeRequiredSkillFrontmatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#mergerequiredskillfrontmatter)

***

### normalizeMarkdownForPrettier()

> `protected` **normalizeMarkdownForPrettier**(`content`): `string`

Defined in: [formatters/src/base-formatter.ts:1108](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1108)

Normalize markdown content to match Prettier formatting.
- Strips common leading indentation from lines
- Trims trailing whitespace from lines
- Normalizes markdown table formatting
- Adds blank lines before lists when preceded by text
- Adds blank lines before code blocks when preceded by text
- Escapes markdown special characters in paths

The result must keep the meaning of the input: table cells, code spans
and list nesting (including tight lists) are never changed.

With `verbatimMarkdown` (`formatting.postFormat: false`) only the common
indentation is removed and the text stays as written.

#### Parameters

##### content

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`normalizeMarkdownForPrettier`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#normalizemarkdownforprettier)

***

### normalizeOutputDir()

> `protected` **normalizeOutputDir**(`dir`): `string`

Defined in: [formatters/src/base-formatter.ts:1462](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1462)

Normalize a user-provided output directory (from `@use ... into "<path>"`
or `skillTargets` config) to a safe forward-slash relative path. Rejects
`..`, `.` and leading slashes so the result can be appended to a target's
dot-directory without escaping it.

#### Parameters

##### dir

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`normalizeOutputDir`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#normalizeoutputdir)

***

### normalizeResourcePath()

> `protected` **normalizeResourcePath**(`relativePath`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:1526](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1526)

Normalize a resource path to a safe, portable relative path.

#### Parameters

##### relativePath

`string`

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`normalizeResourcePath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#normalizeresourcepath)

***

### projectMarkdown()

> `protected` **projectMarkdown**(`ast`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:906](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L906)

The project description: @identity, or else the text of a

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

`string` \| `null`

#### Context

that
only describes the project. Ready to be rendered.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`projectMarkdown`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#projectmarkdown)

***

### referenceProvenance()

> `protected` **referenceProvenance**(`sourcePath`): `string`

Defined in: [formatters/src/base-formatter.ts:1751](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1751)

Generate a provenance comment for a reference file.

#### Parameters

##### sourcePath

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`referenceProvenance`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#referenceprovenance)

***

### referencesMode()

> **referencesMode**(): `"none"` \| `"directory"` \| `"inline"`

Defined in: [formatters/src/formatters/cursor.ts:165](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L165)

How this formatter handles skill references.
- 'directory': emit as separate files in references/ subdirectory
- 'inline': append as sections in the main output file
- 'none': references not supported

#### Returns

`"none"` \| `"directory"` \| `"inline"`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`referencesMode`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#referencesmode)

***

### removeRawFrontmatterKeys()

> `protected` **removeRawFrontmatterKeys**(`rawFrontmatter`, `keys`): `string`

Defined in: [formatters/src/base-formatter.ts:1870](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1870)

Remove top-level keys (with their nested lines) from raw SKILL.md
frontmatter. Used for PromptScript-only keys such as `params`, which are
resolved at compile time and mean nothing to the target tool.

#### Parameters

##### rawFrontmatter

`string`

##### keys

`ReadonlySet`\<`string`\>

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`removeRawFrontmatterKeys`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#removerawfrontmatterkeys)

***

### renderCodeFence()

> `protected` **renderCodeFence**(`content`, `lang?`): `string`

Defined in: [formatters/src/base-formatter.ts:2032](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L2032)

Render content inside a code fence, using a longer fence if the content
itself contains triple backticks (prevents code fence injection).

#### Parameters

##### content

`string`

##### lang?

`string` = `''`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`renderCodeFence`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#rendercodefence)

***

### renderExamplesSection()

> `protected` **renderExamplesSection**(`ast`, `renderer`, `sectionName?`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:1629](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1629)

Render an examples section from the

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### renderer

[`ConventionRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/ConventionRenderer/index.md)

##### sectionName?

`string` = `'Examples'`

Custom section heading name (default: 'Examples')

#### Returns

`string` \| `null`

#### Examples

block.
Shared rendering logic used by Claude, GitHub, and MarkdownInstructionFormatter.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`renderExamplesSection`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#renderexamplessection)

***

### renderKnowledgeSections()

> `protected` **renderKnowledgeSections**(`ast`, `text`, `renderer`): `string`[]

Defined in: [formatters/src/base-formatter.ts:378](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L378)

`knowledgeSections` rendered with the target's convention.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### text

`string` \| `null`

##### renderer

[`ConventionRenderer`](https://getpromptscript.dev/api-reference/formatters/src/classes/ConventionRenderer/index.md)

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`renderKnowledgeSections`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#renderknowledgesections)

***

### resolveSkillDir()

> `protected` **resolveSkillDir**(`defaultSkillBasePath`, `skillName`, `outputDir?`, `options?`): `string`

Defined in: [formatters/src/base-formatter.ts:1489](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1489)

Resolve the directory for a generated skill, respecting per-target skill
base overrides while preserving existing `@use ... into` behavior.

#### Parameters

##### defaultSkillBasePath

`string`

##### skillName

`string`

##### outputDir?

`string`

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`resolveSkillDir`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#resolveskilldir)

***

### resolveTextValues()

> `protected` **resolveTextValues**(`ast`): [`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Defined in: [formatters/src/base-formatter.ts:252](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L252)

Replace AST nodes in block values with their text, so no section ever
prints a node. Type names and placeholders are replaced in every block,
text block values (`key: """..."""`) only in data blocks: in blocks such as
`@shortcuts` a text block can mean a command. The parser already removed
the common indentation, so what is left has a meaning.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Returns

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`resolveTextValues`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#resolvetextvalues)

***

### restrictionItems()

> `protected` **restrictionItems**(`block`, `transform?`): `string`[]

Defined in: [formatters/src/base-formatter.ts:503](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L503)

Entries of `@restrictions`, then its named fields as `Label: value`.
`transform` rewords an entry for the target. Fields keep their wording.

#### Parameters

##### block

[`Block`](https://getpromptscript.dev/api-reference/core/src/interfaces/Block/index.md)

##### transform?

(`text`) => `string`

#### Returns

`string`[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`restrictionItems`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#restrictionitems)

***

### sanitizeResourceFiles()

> `protected` **sanitizeResourceFiles**(`resources`, `targetDir`): [`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)[]

Defined in: [formatters/src/base-formatter.ts:1545](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1545)

Filter resource files to only include safe canonical paths.

#### Parameters

##### resources

`object`[] \| `undefined`

##### targetDir

`string`

#### Returns

[`FormatterOutput`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatterOutput/index.md)[]

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`sanitizeResourceFiles`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#sanitizeresourcefiles)

***

### sectionBody()

> `protected` **sectionBody**(`section`, `header`, `format`): `string`

Defined in: [formatters/src/base-formatter.ts:1066](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1066)

Format a section and drop its header. The header stays in while it is
formatted, so indented code right below it has a margin to be measured from.

#### Parameters

##### section

`string`

##### header

`string`

##### format

(`text`) => `string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`sectionBody`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#sectionbody)

***

### shiftContextHeadings()

> `protected` **shiftContextHeadings**(`text`): `string`

Defined in: [formatters/src/base-formatter.ts:1437](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1437)

Shift

#### Parameters

##### text

`string`

#### Returns

`string`

#### Context

headings so none of them reaches the formatter's own h1
and h2 levels. All headings move by the same amount, so their relative
levels stay as written. Text that already starts at h3 or deeper is
kept as is.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`shiftContextHeadings`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#shiftcontextheadings)

***

### shiftHeadingsToMinLevel()

> `protected` **shiftHeadingsToMinLevel**(`text`, `targetLevel`): `string`

Defined in: [formatters/src/base-formatter.ts:1401](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1401)

Shift all ATX headings by the same amount so the shallowest heading lands
at targetLevel. Levels clamp to h1-h6 and code blocks, fenced or indented, are ignored.

#### Parameters

##### text

`string`

##### targetLevel

`number`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`shiftHeadingsToMinLevel`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#shiftheadingstominlevel)

***

### shortcutSummary()

> `protected` **shortcutSummary**(`value`, `fallback?`): `string`

Defined in: [formatters/src/base-formatter.ts:569](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L569)

Extract a stable one-line summary from any supported shortcut value.

#### Parameters

##### value

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)

##### fallback?

`string` = `''`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`shortcutSummary`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#shortcutsummary)

***

### shouldIncludeSkill()

> `protected` **shouldIncludeSkill**(`name`, `options?`): `boolean`

Defined in: [formatters/src/base-formatter.ts:1481](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1481)

Return true when the target configuration allows emitting the given skill.

#### Parameters

##### name

`string`

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`boolean`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`shouldIncludeSkill`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#shouldincludeskill)

***

### standardsText()

> `protected` **standardsText**(`ast`, `headingLevel?`): `string`

Defined in: [formatters/src/base-formatter.ts:321](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L321)

Free-form `@standards` text, from the legacy text form or written next to
keys, ready to embed under a section heading.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### headingLevel?

`number` = `3`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`standardsText`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#standardstext)

***

### startFormat()

> `protected` **startFormat**(`options?`): `void`

Defined in: [formatters/src/base-formatter.ts:198](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L198)

Call first in `format`, so markdown helpers know whether to keep the text
as written. The state is reset on every call.

#### Parameters

##### options?

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md)

#### Returns

`void`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`startFormat`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#startformat)

***

### stripAllIndent()

> `protected` **stripAllIndent**(`content`): `string`

Defined in: [formatters/src/base-formatter.ts:1297](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1297)

Strip uneven indentation from markdown content.
Used for AGENTS.md where content from multiple sources has inconsistent indentation.
Preserves the nesting of lists and the indentation inside code blocks.

With `verbatimMarkdown` only the common indentation is removed.

#### Parameters

##### content

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`stripAllIndent`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#stripallindent)

***

### targetedAst()

> `protected` **targetedAst**(`input`, `options`, `target?`): [`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

Defined in: [formatters/src/base-formatter.ts:760](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L760)

`applyAgentTargeting` with the text values resolved.

#### Parameters

##### input

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### options

[`FormatOptions`](https://getpromptscript.dev/api-reference/formatters/src/interfaces/FormatOptions/index.md) \| `undefined`

##### target?

`string` = `...`

#### Returns

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`targetedAst`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#targetedast)

***

### transformInjectedSkillContent()

> **transformInjectedSkillContent**(`content`): `string`

Defined in: [formatters/src/base-formatter.ts:1744](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1744)

Default pass-through for injected skill content. Formatters whose target
tools restrict skill frontmatter (e.g. Factory AI) override this hook to
filter unsupported fields before the compiler writes the file.

#### Parameters

##### content

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`transformInjectedSkillContent`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#transforminjectedskillcontent)

***

### truncate()

> `protected` **truncate**(`str`, `max`): `string`

Defined in: [formatters/src/base-formatter.ts:439](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L439)

Truncate string to max length with ellipsis.

#### Parameters

##### str

`string`

##### max

`number`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`truncate`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#truncate)

***

### valueToString()

> `protected` **valueToString**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:546](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L546)

Convert value to string representation.

#### Parameters

##### value

[`Value`](https://getpromptscript.dev/api-reference/core/src/type-aliases/Value/index.md)

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`valueToString`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#valuetostring)

***

### withSkillExamples()

> `protected` **withSkillExamples**(`body`, `examples`): `string`

Defined in: [formatters/src/base-formatter.ts:1666](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1666)

Add the examples of a skill to the end of the body of its skill file. A SKILL.md which
is its own source is read back with the examples, so they must not be added again:
copies at the end are replaced by one, and a section elsewhere in the body stays.

#### Parameters

##### body

`string`

##### examples

`SkillExample`[] \| `undefined`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`withSkillExamples`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#withskillexamples)

***

### yamlDoubleQuoted()

> `protected` **yamlDoubleQuoted**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:1845](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1845)

A double quoted YAML scalar. JSON leaves some characters raw that YAML rejects.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlDoubleQuoted`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamldoublequoted)

***

### yamlKeptIfExact()

> `protected` **yamlKeptIfExact**(`written`, `value`): `string`

Defined in: [formatters/src/base-formatter.ts:1850](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1850)

`written` when it reads back as `value`, else `value` double quoted.

#### Parameters

##### written

`string`

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlKeptIfExact`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlkeptifexact)

***

### yamlPlain()

> `protected` **yamlPlain**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:1855](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1855)

Unquoted, or double quoted when it does not read back as written.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlPlain`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlplain)

***

### yamlPreferredQuoted()

> `protected` **yamlPreferredQuoted**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:1860](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1860)

Single quoted, or double quoted for an apostrophe, escaped only when needed.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlPreferredQuoted`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlpreferredquoted)

***

### yamlQuoted()

> `protected` **yamlQuoted**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:615](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L615)

Escape a value for use inside a double-quoted YAML scalar. A raw line break would
fold into a space, or end the frontmatter in front of a `---` line.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlQuoted`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlquoted)

***

### yamlSingleQuoted()

> `protected` **yamlSingleQuoted**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:1840](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1840)

A single quoted YAML scalar, double quoted when it needs an escape.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlSingleQuoted`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlsinglequoted)

***

### yamlString()

> `protected` **yamlString**(`value`): `string`

Defined in: [formatters/src/base-formatter.ts:1809](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/base-formatter.ts#L1809)

Serialize a string as a YAML scalar, quoting only when required.

#### Parameters

##### value

`string`

#### Returns

`string`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`yamlString`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#yamlstring)

***

### getSupportedVersions()

> `static` **getSupportedVersions**(): `object`

Defined in: [formatters/src/formatters/cursor.ts:161](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/formatters/src/formatters/cursor.ts#L161)

Get supported versions for this formatter.

#### Returns

`object`

##### agents-md

> `readonly` **agents-md**: `object`

###### agents-md.cursorVersion

> `readonly` **cursorVersion**: `"2.4+"` = `'2.4+'`

###### agents-md.description

> `readonly` **description**: `"Plain markdown at AGENTS.md (Cursor 2.4+) — no frontmatter required"` = `'Plain markdown at AGENTS.md (Cursor 2.4+) — no frontmatter required'`

###### agents-md.introduced

> `readonly` **introduced**: `"2025-06"` = `'2025-06'`

###### agents-md.name

> `readonly` **name**: `"agents-md"` = `'agents-md'`

###### agents-md.outputPath

> `readonly` **outputPath**: `"AGENTS.md"` = `'AGENTS.md'`

##### full

> `readonly` **full**: `object`

###### full.cursorVersion

> `readonly` **cursorVersion**: `"2.5+"` = `'2.5+'`

###### full.description

> `readonly` **description**: `"MDC + skills (.agents/skills/<name>/SKILL.md) + subagents (.cursor/agents/<name>.md)"` = `'MDC + skills (.agents/skills/<name>/SKILL.md) + subagents (.cursor/agents/<name>.md)'`

###### full.introduced

> `readonly` **introduced**: `"2025-06"` = `'2025-06'`

###### full.name

> `readonly` **name**: `"full"` = `'full'`

###### full.outputPath

> `readonly` **outputPath**: `".cursor/rules/project.mdc"` = `'.cursor/rules/project.mdc'`

##### legacy

> `readonly` **legacy**: `object`

###### legacy.cursorVersion

> `readonly` **cursorVersion**: `"< 0.45"` = `'< 0.45'`

###### legacy.deprecated

> `readonly` **deprecated**: `true` = `true`

###### legacy.deprecatedSince

> `readonly` **deprecatedSince**: `"2024-12"` = `'2024-12'`

###### legacy.description

> `readonly` **description**: `"Plain text format (.cursorrules) - DEPRECATED"` = `'Plain text format (.cursorrules) - DEPRECATED'`

###### legacy.name

> `readonly` **name**: `"legacy"` = `'legacy'`

###### legacy.outputPath

> `readonly` **outputPath**: `".cursorrules"` = `'.cursorrules'`

##### modern

> `readonly` **modern**: `object`

###### modern.cursorVersion

> `readonly` **cursorVersion**: `"0.45+"` = `'0.45+'`

###### modern.description

> `readonly` **description**: `"MDC format with YAML frontmatter (.cursor/rules/project.mdc) + slash commands (.cursor/commands/)"` = `'MDC format with YAML frontmatter (.cursor/rules/project.mdc) + slash commands (.cursor/commands/)'`

###### modern.introduced

> `readonly` **introduced**: `"2024-12"` = `'2024-12'`

###### modern.name

> `readonly` **name**: `"modern"` = `'modern'`

###### modern.outputPath

> `readonly` **outputPath**: `".cursor/rules/project.mdc"` = `'.cursor/rules/project.mdc'`

##### multifile

> `readonly` **multifile**: `object`

###### multifile.cursorVersion

> `readonly` **cursorVersion**: `"0.45+"` = `'0.45+'`

###### multifile.description

> `readonly` **description**: `"Multiple MDC files with glob-based targeting + slash commands"` = `'Multiple MDC files with glob-based targeting + slash commands'`

###### multifile.introduced

> `readonly` **introduced**: `"2024-12"` = `'2024-12'`

###### multifile.name

> `readonly` **name**: `"multifile"` = `'multifile'`

###### multifile.outputPath

> `readonly` **outputPath**: `".cursor/rules/project.mdc"` = `'.cursor/rules/project.mdc'`