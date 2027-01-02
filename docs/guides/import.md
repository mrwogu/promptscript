---
title: Importing Existing AI Instructions
description: Convert CLAUDE.md, GitHub Copilot, Cursor, and other AI instruction files into PromptScript
---

# Importing Existing AI Instructions

The `prs import` command converts existing AI instruction files into PromptScript format. This allows teams to adopt PromptScript without losing their existing configurations.

## Supported Formats

| Source Format    | File                                        |
| :--------------- | :------------------------------------------ |
| Claude Code      | `CLAUDE.md`                                 |
| GitHub Copilot   | `.github/copilot-instructions.md`           |
| Cursor           | `.cursorrules`, `.cursor/rules.md`, `*.mdc` |
| rulesync         | A rule in `.rulesync/rules/`                |
| Generic Markdown | Any `.md` file                              |

`prs import` reads one file. For a whole project of [Ruler](migrate-from-ruler.md) or
[rulesync](migrate-from-rulesync.md) use `prs migrate`.

## Cursor Rule Files

The frontmatter of a `.cursor/rules/*.mdc` file sets its scope and is never imported as text.

| Frontmatter                  | Result                                                 |
| :--------------------------- | :----------------------------------------------------- |
| `alwaysApply: true`          | Global text, mapped like any other instruction file    |
| `globs`                      | A `@guards` entry with these globs and the description |
| No `globs`, not always apply | A `@guards` entry with `applyTo: ["**"]` and a warning |

Cursor loads a rule with only a `description` when the agent asks for it. PromptScript has no such
scope, so the rule applies to every file and the warning says so. Keys that the result does not
show, for example the `description` of a rule that always applies, are named in a warning.

Not every target writes `@guards`, so keep the source files. `prs import`, `prs init` and
`prs migrate` print a warning that names each imported rule and lists the configured targets that do
not write it. `claude`, `github`, `factory` and `grok` do not write them with `version: simple`.
`factory` writes them as skills. Cursor writes them only with `version: multifile` or `full`. When
`prs init` imports such rules, it sets `version: multifile` for Cursor in the new config. Grok writes
them by default, so `prs init` sets no version for it. Grok then also writes `CLAUDE.md` and
`.claude/rules/`. When you have your own files with these names, `prs compile` asks before it
overwrites them, and stops in a non-interactive run. `prs migrate` and `prs import` do not change a
config.

## Quick Start

```bash
# Import a single file
prs import CLAUDE.md

# Preview the conversion
prs import CLAUDE.md --dry-run

# Import with roundtrip validation
prs import CLAUDE.md --validate

# Specify output directory
prs import CLAUDE.md --output ./my-project
```

## How It Works

1. **Detect Format** - Automatically identifies the source format from the filename
2. **Parse Sections** - Extracts markdown headings and content blocks
3. **Classify** - Heuristically maps sections to PromptScript blocks (`@identity`, `@restrictions`, `@knowledge`, `@context`, `@guards`)
4. **Score** - Assigns a confidence score (0-100%) to each classification
5. **Emit** - Generates `.prs` output with `# REVIEW:` comments on low-confidence sections

## Heading Text

A heading can carry the instruction itself, so it is imported. The text blocks `@identity`,
`@context` and `@knowledge` keep it as a heading line above the section, at its original level.
A first level heading that only repeats the file name, such as `# CLAUDE.md`, is left out.
Up to three spaces before the `#` are allowed. With four spaces the line is code, and an indented
heading inside a list item stays in that item. A byte order mark before the first heading is
skipped.

A section goes to one block together with its subsections, so no subsection leaves its parent. The
import classifies it by its own heading. First and second level headings start a section, and
deeper headings belong to the section above. A single `#` heading at the top is the title of the
file, so its `##` sections are classified on their own. In a file without `##` headings, the
shallowest level starts a section. In a file with several `#` headings, each `#` section keeps its
`##` headings.

A list cannot hold a heading. So only a section headed `Don'ts`, `Restrictions` or `Forbidden`
that has no subsections becomes `@restrictions`, and the compiled file shows the title of that
block. Every other section with a list, including `Rules` or `Code Style`, stays in `@context` with
its heading. The import of markdown files does not create `@standards`.

A title above a section is not repeated when the section goes to `@knowledge` or `@restrictions`.

A text that two files have is written once. It is compared together with all the headings above it,
so text never moves under another heading. The same goes for a lead line, the paragraph directly
above a list, a code block, a table or a quote, such as `Do not:`. When only a part of a list is
new, its lead line is written again above that part. An item that is under `Do:` in one file and
under `Do not:` in another one is kept in both places. A list item and the indented text below it
are compared as one text, so when they differ the item is written again. A code block directly after
an item belongs to it too, even without an indent. Indented code is one text too, together with the
blank lines inside it. In `@restrictions`, items without a lead line come first, also the items
after a divider (`---`), because a list has no divider. In `@context`, text without a heading comes
first, and there the lists without a lead line come before the others. A section that starts deeper
than the section before it goes up to that level, together with its subsections, so the other
section does not take it in. A title stands only above the sections of its own file, or of a file
with the same title. Other sections after it go up to the first level.

A file that only references other imported files (`@AGENTS.md`) is skipped, and its headings are
named in a warning. A Cursor rule with `alwaysApply: true` and no text is skipped too.

## Emitted Shapes

`@restrictions` becomes a list of strings and `@standards` becomes a `code` list, which are the
shapes `prs validate --strict` expects. Other rules still apply to the text itself. For example,
a literal `{{name}}` in imported text is reported as an unresolved parameter (PS045).

Bullets and prose paragraphs start items. Nested bullets, tables, code blocks, HTML comments and
further paragraphs stay in their item. Soft-wrapped lines are joined, ordered items keep their
numbers, thematic breaks are dropped and empty sections are not written.

When several files have an identity, `prs init` and `prs migrate` keep the longest one in
`@identity`. Paragraphs that only the other ones have go to `@context`, and a `# REVIEW:` comment
names the file.

`@identity`, `@context` and `@knowledge` are text blocks. Text that holds `"""` is written there in
a [longer fence](../reference/language.md#text-that-holds-triple-quotes), so it stays the same. That
file and `project.prs` then declare syntax `1.7.0`. A heading that starts the text of such a block
stays in the text, so the compiled output is the same as without the quotes.

`prs migrate` updates the version of an existing entry from `1.5.0` on. When the entry declares an
older version or none, or does not parse, it writes nothing and stops: raising
the version can change the compiled output. Raise it yourself, check the output with
`prs compile --dry-run` and run `prs migrate` again. It only prints a warning when the entry holds
four quotes in a row, because they could then be read another way. `prs import` leaves the entry as
it is and says to run `prs validate --fix` when its version is older. `@restrictions`,
`@standards` and `@guards` keep such text in a string.

A `*.instructions.md` file, or a file in `.github/instructions/` with `applyTo`, becomes a
`@guards` entry. `applyTo` can be a string or a list of strings. Commas separate globs in one string.
Line breaks separate globs only in a `|` block. A `>` block and a value continued on the next line
join the lines with a space, and the command warns about a space inside a glob. The guard description is the `description` of the frontmatter, or the first
`#` heading.

A `*.instructions.md` file without a usable `applyTo` gets `applyTo: ["**"]` under a `# REVIEW:`
comment. This is the same for `prs import` of a file or a directory, `prs init` and `prs migrate`,
and each of them prints a warning with the file.

Other frontmatter keys, for example `excludeAgent`, are not imported. The command prints a warning
with the file and the key. It also warns about an empty `applyTo` list item and about frontmatter
that is not valid YAML.

YAML reads a leading `*` as an alias and a leading `!` as a tag. The importer also reads such a
glob without quotes, as in `applyTo: **/*.ts` or `- !src/legacy/**`, under `applyTo`, `globs` and
`paths`. Quote it inside an inline `[...]` list. A `description` with a colon followed by a space is read without quotes too.

`prs import <directory>` writes all `*.instructions.md` files of the directory into one `@guards`
block.

## Confidence Scoring

Each section receives a confidence score:

- **HIGH (>80%)** - Strong pattern match (e.g., "You are..." maps to `@identity`)
- **MEDIUM (50-80%)** - Ambiguous patterns requiring review
- **LOW (<50%)** - No clear match, classified as `@context`

The command prints one line with the number of LOW sections and the file to look at. No text of them is
lost. Move a list of rules to `@standards` if you like. With `prs --verbose import` you also see their
headings and the scores.

Sections below HIGH confidence include `# REVIEW:` comments in the generated output. Always review the imported file before using it in production.

## CLI Options

```
prs import <file> [options]

Options:
  -f, --format <format>   Force source format (claude, github, cursor, rulesync, generic)
  -o, --output <dir>      Output directory (default: .promptscript)
  --dry-run               Preview output without writing files
  --validate              Run roundtrip validation after import
```

## Roundtrip Validation

The `--validate` flag parses the generated `.prs` output with the PromptScript parser to verify it is syntactically valid. This catches any edge cases where the import produces invalid PromptScript syntax.

## After Import

1. Review the generated `imported.prs` file
2. Check `# REVIEW:` comments and adjust block classifications
3. Add `@meta` fields (team, description) as needed
4. Set up `promptscript.yaml` with your compilation targets
5. Run `prs compile` to generate output for your AI tools

## Programmatic Usage

`@promptscript/importer` is not published to npm, so this example works inside the PromptScript repository only. Outside of it, use the `prs import` command.

```typescript
import { importFile } from '@promptscript/importer';

const result = await importFile('./CLAUDE.md');
console.log(result.prsContent); // Generated .prs content
console.log(result.totalConfidence); // Average confidence (0-1)
console.log(result.warnings); // Low-confidence warnings
console.log(result.sections); // Classified sections
```
