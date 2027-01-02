# CursorFormatter

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: CursorFormatter

Defined in: [formatters/src/formatters/cursor.ts:167](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L167)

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

Defined in: [formatters/src/formatters/cursor.ts:171](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L171)

Default convention for this formatter

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`defaultConvention`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#defaultconvention)

***

### description

> `readonly` **description**: `"Cursor rules (MDC with frontmatter)"` = `'Cursor rules (MDC with frontmatter)'`

Defined in: [formatters/src/formatters/cursor.ts:170](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L170)

Human-readable description

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`description`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#description)

***

### name

> `readonly` **name**: `"cursor"` = `'cursor'`

Defined in: [formatters/src/formatters/cursor.ts:168](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L168)

Unique formatter identifier

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`name`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#name)

***

### outputPath

> `readonly` **outputPath**: `".cursor/rules/project.mdc"` = `CURSOR_VERSIONS.modern.outputPath`

Defined in: [formatters/src/formatters/cursor.ts:169](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L169)

Default output file path

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`outputPath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#outputpath)

***

### sharedFileRank

> `readonly` **sharedFileRank**: `3` = `3`

Defined in: [formatters/src/formatters/cursor.ts:173](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L173)

Some entries of `@standards` and the project name are not in it

***

### standardsExtractor

> `protected` `readonly` **standardsExtractor**: `StandardsExtractor`

Defined in: [formatters/src/base-formatter.ts:204](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L204)

Shared standards extractor for consistent extraction across all formatters.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`standardsExtractor`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#standardsextractor)

***

### CONTEXT\_RENDERED\_KEYS

> `protected` `readonly` `static` **CONTEXT\_RENDERED\_KEYS**: `ReadonlySet`\<`string`\>

Defined in: [formatters/src/base-formatter.ts:602](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L602)

`@context` keys that already have a dedicated rendering path. Anything
outside this set is generic and must be surfaced by the context section.

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`CONTEXT_RENDERED_KEYS`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#context_rendered_keys)

## Methods

### appendGenericStandardItems()

> `protected` **appendGenericStandardItems**(`items`, `props`, `knownKeys`): `void`

Defined in: [formatters/src/base-formatter.ts:746](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L746)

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

### architectureBody()

> `protected` **architectureBody**(`ast`, `normalize`): `string` \| `null`

Defined in: [formatters/src/base-formatter.ts:644](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L644)

The body of the Architecture section: the `architecture` property of `@context`, then the
`## Architecture` section of its text. Returns null when there is neither.

#### Parameters

##### ast

[`Program`](https://getpromptscript.dev/api-reference/core/src/interfaces/Program/index.md)

##### normalize

(`text`) => `string`

How the target writes the lines of the section

#### Returns

`string` \| `null`

#### Inherited from

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`architectureBody`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#architecturebody)

***

### codeStandardsBody()

> `protected` **codeStandardsBody**(`ast`, `standards`, `renderer`): `string`

Defined in: [formatters/src/base-formatter.ts:906](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L906)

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

Defined in: [formatters/src/base-formatter.ts:767](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L767)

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

Defined in: [formatters/src/base-formatter.ts:629](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L629)

Read the `architecture` property of `@context`. It stands in the Architecture section in
front of the `## Architecture` heading of the block text, when a source has both.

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

Defined in: [formatters/src/base-formatter.ts:660](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L660)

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

Defined in: [formatters/src/base-formatter.ts:588](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L588)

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

Defined in: [formatters/src/base-formatter.ts:210](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L210)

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

Defined in: [formatters/src/base-formatter.ts:1468](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1468)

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

Defined in: [formatters/src/base-formatter.ts:561](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L561)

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

Defined in: [formatters/src/base-formatter.ts:875](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L875)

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

Defined in: [formatters/src/base-formatter.ts:850](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L850)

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

Defined in: [formatters/src/base-formatter.ts:731](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L731)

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

Defined in: [formatters/src/base-formatter.ts:891](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L891)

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

Defined in: [formatters/src/base-formatter.ts:538](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L538)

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

Defined in: [formatters/src/base-formatter.ts:693](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L693)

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

Defined in: [formatters/src/base-formatter.ts:1620](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1620)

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

Defined in: [formatters/src/base-formatter.ts:978](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L978)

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

Defined in: [formatters/src/base-formatter.ts:1631](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1631)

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

Defined in: [formatters/src/base-formatter.ts:1949](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1949)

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

Defined in: [formatters/src/base-formatter.ts:1963](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1963)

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

Defined in: [formatters/src/base-formatter.ts:305](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L305)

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

Defined in: [formatters/src/base-formatter.ts:298](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L298)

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

Defined in: [formatters/src/formatters/cursor.ts:198](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L198)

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

Defined in: [formatters/src/base-formatter.ts:431](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L431)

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

Defined in: [formatters/src/base-formatter.ts:183](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L183)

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

Defined in: [formatters/src/base-formatter.ts:423](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L423)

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

Defined in: [formatters/src/base-formatter.ts:1995](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1995)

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

Defined in: [formatters/src/base-formatter.ts:455](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L455)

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

Defined in: [formatters/src/base-formatter.ts:477](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L477)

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

Defined in: [formatters/src/formatters/cursor.ts:186](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L186)

Dot directory of the target, by default the parent of a `<dir>/skills`
skill base path, or null when there is none.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getDotDir`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getdotdir)

***

### getMetaField()

> `protected` **getMetaField**(`ast`, `key`): `string` \| `undefined`

Defined in: [formatters/src/base-formatter.ts:445](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L445)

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

Defined in: [formatters/src/base-formatter.ts:1806](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1806)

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

Defined in: [formatters/src/base-formatter.ts:1796](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1796)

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

Defined in: [formatters/src/base-formatter.ts:291](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L291)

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

Defined in: [formatters/src/base-formatter.ts:222](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L222)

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

Defined in: [formatters/src/base-formatter.ts:394](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L394)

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

Defined in: [formatters/src/base-formatter.ts:408](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L408)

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

Defined in: [formatters/src/formatters/cursor.ts:190](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L190)

Base path for skills, or null if formatter has no skill support.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getSkillBasePath`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getskillbasepath)

***

### getSkillFileName()

> **getSkillFileName**(): `string` \| `null`

Defined in: [formatters/src/formatters/cursor.ts:194](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L194)

Skill file name, or null if formatter has no skill support.

#### Returns

`string` \| `null`

#### Overrides

[`BaseFormatter`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md).[`getSkillFileName`](https://getpromptscript.dev/api-reference/formatters/src/classes/BaseFormatter/index.md#getskillfilename)

***

### gitFieldItems()

> `protected` **gitFieldItems**(`git`): `string`[]

Defined in: [formatters/src/base-formatter.ts:833](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L833)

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

Defined in: [formatters/src/base-formatter.ts:964](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L964)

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

Defined in: [formatters/src/base-formatter.ts:1090](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1090)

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

Defined in: [formatters/src/base-formatter.ts:1789](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1789)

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

Defined in: [formatters/src/base-formatter.ts:1775](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1775)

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

Defined in: [formatters/src/base-formatter.ts:1782](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1782)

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

Defined in: [formatters/src/base-formatter.ts:333](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L333)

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

Defined in: [formatters/src/base-formatter.ts:944](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L944)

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

Defined in: [formatters/src/base-formatter.ts:1072](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1072)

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

Defined in: [formatters/src/base-formatter.ts:361](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L361)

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

Defined in: [formatters/src/base-formatter.ts:788](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L788)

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

Defined in: [formatters/src/base-formatter.ts:533](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L533)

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

Defined in: [formatters/src/base-formatter.ts:1918](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1918)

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

Defined in: [formatters/src/base-formatter.ts:1124](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1124)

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

Defined in: [formatters/src/base-formatter.ts:1478](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1478)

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

Defined in: [formatters/src/base-formatter.ts:1542](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1542)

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

Defined in: [formatters/src/base-formatter.ts:922](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L922)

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

Defined in: [formatters/src/base-formatter.ts:1767](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1767)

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

Defined in: [formatters/src/formatters/cursor.ts:182](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L182)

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

Defined in: [formatters/src/base-formatter.ts:1886](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1886)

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

Defined in: [formatters/src/base-formatter.ts:2048](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L2048)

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

Defined in: [formatters/src/base-formatter.ts:1645](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1645)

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

Defined in: [formatters/src/base-formatter.ts:377](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L377)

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

Defined in: [formatters/src/base-formatter.ts:1505](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1505)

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

Defined in: [formatters/src/base-formatter.ts:251](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L251)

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

Defined in: [formatters/src/base-formatter.ts:502](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L502)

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

Defined in: [formatters/src/base-formatter.ts:1561](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1561)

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

Defined in: [formatters/src/base-formatter.ts:1082](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1082)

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

Defined in: [formatters/src/base-formatter.ts:1453](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1453)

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

Defined in: [formatters/src/base-formatter.ts:1417](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1417)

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

Defined in: [formatters/src/base-formatter.ts:568](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L568)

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

Defined in: [formatters/src/base-formatter.ts:1497](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1497)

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

Defined in: [formatters/src/base-formatter.ts:320](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L320)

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

Defined in: [formatters/src/base-formatter.ts:197](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L197)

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

Defined in: [formatters/src/base-formatter.ts:1313](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1313)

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

Defined in: [formatters/src/base-formatter.ts:776](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L776)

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

Defined in: [formatters/src/base-formatter.ts:1760](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1760)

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

Defined in: [formatters/src/base-formatter.ts:438](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L438)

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

Defined in: [formatters/src/base-formatter.ts:545](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L545)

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

Defined in: [formatters/src/base-formatter.ts:1682](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1682)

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

Defined in: [formatters/src/base-formatter.ts:1861](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1861)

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

Defined in: [formatters/src/base-formatter.ts:1866](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1866)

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

Defined in: [formatters/src/base-formatter.ts:1871](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1871)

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

Defined in: [formatters/src/base-formatter.ts:1876](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1876)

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

Defined in: [formatters/src/base-formatter.ts:614](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L614)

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

Defined in: [formatters/src/base-formatter.ts:1856](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1856)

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

Defined in: [formatters/src/base-formatter.ts:1825](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/base-formatter.ts#L1825)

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

Defined in: [formatters/src/formatters/cursor.ts:178](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/formatters/src/formatters/cursor.ts#L178)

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