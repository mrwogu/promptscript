---
title: Getting Started
description: Install the PromptScript CLI, create your first .prs file, and compile native instructions for Claude Code, GitHub Copilot, Cursor, and 47 more AI coding agents.
---

# Getting Started

Install the `prs` CLI, write your AI rules in one `.prs` file, and compile it into the files each
AI coding tool reads, such as `CLAUDE.md` or `.github/copilot-instructions.md`.

## Choose Your Path

| Your situation                                                     | Go to                                                                                      |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| New to PromptScript, no instruction files yet                      | [Installation](#installation), then [Quick Start: New Projects](#quick-start-new-projects) |
| You already have `CLAUDE.md`, `AGENTS.md`, Copilot or Cursor rules | [Quick Start: Migrating Existing Projects](#quick-start-migrating-existing-projects)       |
| You use Ruler                                                      | [Migrate from Ruler](guides/migrate-from-ruler.md)                                         |
| You use rulesync                                                   | [Migrate from rulesync](guides/migrate-from-rulesync.md)                                   |
| You use PromptScript 2.0                                           | [What Is New in 2.1](guides/whats-new-2-1.md)                                              |
| You want to try it without installing                              | [Playground](/playground/)                                                                 |
| You use PromptScript 1.15                                          | [Upgrade 1.15 to 1.16](guides/upgrade-1-15-to-1-16.md)                                     |
| You use PromptScript 1.29 or 1.30                                  | [Upgrade 1.29 or 1.30 to 2.0](guides/upgrade-1-29-to-2-0.md)                               |
| You look up syntax                                                 | [Language Reference](reference/language.md)                                                |

New words like target, block, or registry are explained in the [Glossary](glossary.md).

## Installation

You need Node.js 22.22 or later, or Deno.

::::tabs
:::tab[npm]

```bash
npm install -g @promptscript/cli
```
:::
:::tab[pnpm]

```bash
pnpm add -g @promptscript/cli
```
:::
:::tab[yarn]

```bash
yarn global add @promptscript/cli
```
:::
:::tab[Deno]

```bash
deno install -g --allow-env --allow-sys --allow-read --allow-write --allow-net --allow-run npm:@promptscript/cli
```

Requires a Deno-capable CLI release (1.20.0 or later) and Deno 2.9+.
:::
::::

Verify installation:

```bash
prs --version
```

The CLI also runs under Deno and can be compiled into a standalone binary
with no runtime dependencies. See the
[CLI reference](reference/cli.md#running-under-deno) for the full Deno guide.

## Quick Start: New Projects

You write one file, check it, compile it for Claude Code, GitHub Copilot and Cursor, and commit the
result.

### 1. Initialize Your Repository

Run this in the root of your project:

```bash
prs init --yes --targets claude github cursor
```

No project yet? Make an empty one first, then run the command above in it:

```bash
mkdir my-app
cd my-app
git init
```

`prs init` writes these files:

```text
✔ PromptScript initialized

Created:
  ✓ promptscript.yaml
  ✓ .promptscript/project.prs
  ✓ .promptscript/skills/promptscript/SKILL.md
  ✓ .claude/skills/promptscript/SKILL.md
  ✓ .github/skills/promptscript/SKILL.md
  ✓ .agents/skills/promptscript/SKILL.md
```

Two files are yours to edit:

- `promptscript.yaml` lists the targets, that is the AI tools you compile for.
- `.promptscript/project.prs` is the source of all instructions.

The rest is written for you. The `promptscript` skill teaches your AI tool to read and write `.prs`
files. You can [turn it off](reference/config.md#includepromptscriptskill). The command also installs
[hooks](guides/hooks.md), which compile again when an AI tool edits a `.prs` file. Add `--no-hooks`
when you do not want them.

Without `--yes` and `--targets`, `prs init` asks for the project name, a registry, a parent
configuration and the targets. You can skip the registry and the parent for now.

### 2. Write Your Rules

Replace the content of `.promptscript/project.prs`:

```promptscript
@meta {
  id: "my-app"
  syntax: "1.6.0"
}

@identity {
  """
  You work on my-app, an HTTP API for orders written in TypeScript.
  """
}

@standards {
  code: [
    "Use async/await, not callbacks",
    "Validate every request body before you use it"
  ]
  testing: ["Write a test for each bug fix"]
}

@restrictions {
  - "Never commit secrets or .env files"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0GNGnliJcRewyFZ8gIwUAbBQAMm1gF8xY7tM5YIWRcK1yQm7+MEBNZgBXQQB3ZmoAa0E2QSVVdTpBDHEACQAVdIAFQQBBLIBJQTAImOopGFow6lcOcQhxdMU0GABlRhq0LApPH2s7Vgc4AVYpDHK4Dz8WCtlkTwl5AFU4GGSdVkYAegxQjFck1mYsQUYMKCgAIwxGSLh5OgWvADVz6Ww1mAA3SvdqGAAjkF4CdLswpO5LjASv9BIpgoIgqtJFhrBIALqeDjDBoAczm8gA6jUOMlBNiTjDBDAbjhBJcgrjihBCPJMbZ7KxuP9hjVGC42JNRH5lF4AHLfSqnZgkEiuQSrDr8SalCicL7M2D3Xw2EA2dEMZzURT4IikcgwKi0EAMH60CBsfBGPVAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

- `@meta` names the project and the syntax version.
- `@identity` says what the project is and what the AI does in it.
- `@standards` has the rules to follow, in groups you name yourself.
- `@restrictions` has the things to never do.

Two things help you to write: the [VS Code extension](guides/vscode.md) shows errors and suggestions
while you type, and the `promptscript` skill lets your AI tool write the source. In Claude Code, for
example:

```text
/promptscript add a rule that every new route needs a contract test
```

### 3. Validate

```bash
prs validate --strict
```

```text
✔ Validation successful

  ✓ No issues found
```

An error shows the file, the line and the column. This is a missing comma after the first rule in
`code`:

```text
  ✗ Expecting token of type --> RBracket <-- but found --> '"Validate every request body before you use it"' <--
    at /path/to/my-app/.promptscript/project.prs:15:5
```

### 4. Compile

```bash
prs compile
```

```text
  ✓ /path/to/my-app/.agents/skills/promptscript/SKILL.md
  ✓ /path/to/my-app/.claude/skills/promptscript/SKILL.md
  ✓ /path/to/my-app/.cursor/rules/project.mdc
  ✓ /path/to/my-app/.github/copilot-instructions.md
  ✓ /path/to/my-app/.github/skills/promptscript/SKILL.md
  ✓ /path/to/my-app/AGENTS.md
  ✓ /path/to/my-app/CLAUDE.md
  ✓ /path/to/my-app/.promptscript-generated.json
✔ Compilation successful
```

Each tool gets the same rules in its own format. This is `CLAUDE.md`:

<!-- output:claude for="my-app" -->

```markdown
# CLAUDE.md

## Project

You work on my-app, an HTTP API for orders written in TypeScript.

## Code Style

- Use async/await, not callbacks
- Validate every request body before you use it
- Write a test for each bug fix

## Don'ts

- Don't commit secrets or .env files
```

<!-- /output -->

Cursor reads `.cursor/rules/project.mdc`. GitHub Copilot reads `.github/copilot-instructions.md`,
and `AGENTS.md` comes from the Copilot target too.

Do not edit these files. The next compile replaces your change. Edit `project.prs` instead.

`.promptscript-generated.json` lists the files which PromptScript wrote. With it, compile can write
its own files again and remove old ones, and it asks before it touches a file of yours. Commit it too.

### 5. Commit

Commit the source and the generated files. Then everybody in the team has the same instructions,
also without PromptScript installed:

```bash
git add .
git commit -m "chore: set up promptscript"
```

### 6. Change a Rule

Add a third rule to `code` in `project.prs`:

```text
  code: [
    "Use async/await, not callbacks",
    "Validate every request body before you use it",
    "Return errors as application/problem+json"
  ]
```

Compile and look at the result:

```bash
prs compile
git diff --stat
```

```text
 .cursor/rules/project.mdc       | 3 ++-
 .github/copilot-instructions.md | 3 ++-
 .promptscript/project.prs       | 3 ++-
 CLAUDE.md                       | 3 ++-
 4 files changed, 8 insertions(+), 4 deletions(-)
```

One edit, three tools updated. That is the whole workflow: edit, validate, compile, commit.

Next, [add a skill, an agent and an MCP server](guides/first-capabilities.md) to the same project.

## Quick Start: Migrating Existing Projects

`prs migrate` reads:

- `CLAUDE.md`, `AGENTS.md`, GitHub Copilot and Cursor rules, see [the formats](guides/import.md)
- whole projects of [Ruler](guides/migrate-from-ruler.md) and
  [rulesync](guides/migrate-from-rulesync.md)

See first what would happen. Nothing is written:

```bash
prs migrate --static --dry-run
```

Then convert them:

```bash
prs migrate --static
prs validate --strict
prs compile --dry-run
```

Your old files are not changed by this. `prs migrate` also adds the `promptscript` skill, so you can ask
your AI tool to sort the imported rules. In a project which has a `promptscript.yaml` already,
`prs migrate --static` does not add it. There `prs compile` writes the skill, unless
[`includePromptScriptSkill`](reference/config.md#includepromptscriptskill) is `false`. The dry run of `prs compile` marks each file which
PromptScript did not write as a conflict:

```text
  ⚠ Would conflict: /path/to/old-app/CLAUDE.md (not generated by PromptScript)
```

Before you replace them, read the [Migration Guide](guides/migration.md). It shows how to compare the
old and the new files, and how to replace them so that you can go back.

`prs migrate --llm` is the other way. It writes a prompt, and your AI tool does the conversion. See
[AI Migration Best Practices](guides/ai-migration-best-practices.md).

## What's Next?

<div class="ref-list">

<a href="../guides/first-capabilities/" class="ref-item">
  <div class="ref-item__icon ref-item__icon--green">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>
  </div>
  <div class="ref-item__content">
    <h3>Skill, Agent and MCP Server</h3>
    <p>Add them to the project from this page.</p>
  </div>
  <div class="ref-item__arrow">→</div>
</a>

<a href="../tutorial/" class="ref-item">
  <div class="ref-item__icon ref-item__icon--purple">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M12 3L1 9l4 2.18v6L12 21l7-3.82v-6l2-1.09V17h2V9zm6.82 6L12 12.72L5.18 9L12 5.28zM17 16l-5 2.72L7 16v-3.27l5 2.72l5-2.72z"/></svg>
  </div>
  <div class="ref-item__content">
    <h3>Tutorial: Team Layers</h3>
    <p>After your first compile, build an organization, team, and project hierarchy.</p>
  </div>
  <div class="ref-item__arrow">→</div>
</a>

<a href="../reference/language/" class="ref-item">
  <div class="ref-item__icon ref-item__icon--blue">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zm4 18H6V4h7v5h5zM9 13v2h6v-2zm0 4v2h6v-2z"/></svg>
  </div>
  <div class="ref-item__content">
    <h3>Language Reference</h3>
    <p>Learn the full PromptScript syntax - blocks, directives, and inheritance.</p>
  </div>
  <div class="ref-item__arrow">→</div>
</a>

<a href="../reference/cli/" class="ref-item">
  <div class="ref-item__icon ref-item__icon--cyan">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M20 19V7H4v12h16m0-16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16m-7 14v-2h5v2h-5m-3.42-4L5.57 9H8.4l3.3 3.3c.39.39.39 1.03 0 1.42L8.42 17H5.59l4-4z"/></svg>
  </div>
  <div class="ref-item__content">
    <h3>CLI Reference</h3>
    <p>Explore all CLI commands - compile, validate, pull, and more.</p>
  </div>
  <div class="ref-item__arrow">→</div>
</a>

<a href="../examples/" class="ref-item">
  <div class="ref-item__icon ref-item__icon--green">
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M3 3h8v8H3zm2 2v4h4V5zm8-2h8v8h-8zm2 2v4h4V5zM3 13h8v8H3zm2 2v4h4v-4zm13 2h-2v-2h2v-2h-2v2h-2v-2h-2v2h2v2h-2v2h2v-2h2v2h2v2h2v-2h-2z"/></svg>
  </div>
  <div class="ref-item__content">
    <h3>Examples</h3>
    <p>Browse real-world configuration examples for various use cases.</p>
  </div>
  <div class="ref-item__arrow">→</div>
</a>

</div>
