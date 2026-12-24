---
title: Getting Started
description: Install the PromptScript CLI, create your first .prs file, and compile native instructions for Claude Code, GitHub Copilot, Cursor, and 47 more AI coding agents.
---

# Getting Started

Install the `prs` CLI, describe your AI rules in `.prs` files, and compile them into the
files each AI coding tool reads, such as `CLAUDE.md` or `.github/copilot-instructions.md`.

## Choose Your Path

| Your situation                             | Go to                                                                          |
| ------------------------------------------ | ------------------------------------------------------------------------------ |
| New to PromptScript, new or empty project  | [Installation](#installation), then [Quick Start: New Projects](#quick-start-new-projects) |
| You already have `CLAUDE.md`, `AGENTS.md`, Copilot or Cursor rules | [Quick Start: Migrating Existing Projects](#quick-start-migrating-existing-projects) |
| You want to try it without installing      | [Playground](/playground/)                                                     |
| You use PromptScript 1.15                  | [Upgrade 1.15 to 1.16](guides/upgrade-1-15-to-1-16.md)                         |
| You use PromptScript 1.29                  | [Upgrade 1.29 to 2.0](guides/upgrade-1-29-to-2-0.md)                         |
| You look up syntax                         | [Language Reference](reference/language.md)                                    |

New words like target, block, or registry are explained in the [Glossary](glossary.md).
Reach a validated compile first, then add registries, enterprise policy, or target-specific
customization.

## Installation

Install the CLI toolchain to compile, validate, and manage your PromptScript files.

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

## Interactive Initialization

PromptScript guides you through setup with an interactive initializer that auto-detects your tech stack and helps you inherit standards from your organization's registry.

<!-- prettier-ignore -->
<div class="init-demo" id="init-demo">
<div class="init-demo__wrapper">
<div class="init-demo__terminal">
<div class="init-demo__header">
<span class="init-demo__dot init-demo__dot--red"></span>
<span class="init-demo__dot init-demo__dot--yellow"></span>
<span class="init-demo__dot init-demo__dot--green"></span>
<span class="init-demo__title">Terminal</span>
<button class="init-demo__replay" title="Replay animation">↻ Replay</button>
</div>
<div class="init-demo__output"></div>
</div>
<div class="init-demo__generated">
<div class="init-demo__generated-header">
<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 7L9 19l-5.5-5.5l1.41-1.41L9 16.17L19.59 5.59z"/></svg>
Generated Files
</div>
<div class="init-demo__files-grid">
<div class="init-demo__file-preview">
<div class="init-demo__file-preview-header">promptscript.yaml</div>
<pre class="init-demo__file-preview-content"><span class="key">id:</span> <span class="str">my-app</span>
<span class="key">syntax:</span> <span class="str">"1.5.0"</span>

<span class="key">targets:</span>
  - <span class="str">github</span>
  - <span class="str">claude</span>
  - <span class="str">cursor</span>

<span class="key">validation:</span>
  <span class="key">rules:</span>
    <span class="key">empty-block:</span> <span class="str">warning</span></pre>
</div>
<div class="init-demo__file-preview">
<div class="init-demo__file-preview-header">.promptscript/project.prs</div>
<pre class="init-demo__file-preview-content"><span class="kw">@meta</span> {
  <span class="key">id:</span> <span class="str">"my-app"</span>
  <span class="key">syntax:</span> <span class="str">"1.5.0"</span>
}

<span class="kw">@inherit</span> <span class="str">@company/react-app</span>

<span class="kw">@context</span> {
  <span class="key">framework:</span> <span class="str">"React 18"</span>
  <span class="key">language:</span> <span class="str">"TypeScript"</span>
  <span class="key">testing:</span> <span class="str">"Vitest"</span>
}</pre>
</div>
</div>
</div>
</div>
</div>

**Key features:**

- **Auto-detection** - Recognizes package.json, tsconfig, frameworks, and test runners
- **Registry integration** - Browse and inherit from your organization's published standards
- **Multi-target setup** - Select which AI tools you want to generate output for
- **Pre-configured** - Generates ready-to-compile configuration based on your stack

## Quick Start: New Projects

### 1. Initialize Your Repository

Run the init command at the root of your project (where `package.json` or equivalent resides).
PromptScript will auto-detect your tech stack (TypeScript, Python, etc.) to generate relevant initial prompts.

```bash
prs init
```

This creates the scaffolding for your AI infrastructure:

- `promptscript.yaml` - **Compiler Configuration** (minimal, comment-free YAML)
- `.promptscript/project.prs` - **Source of Truth** (your rules, identity, and skills)

Detected AI tools are preselected. If none are detected, choose targets interactively. For
non-interactive setup, pass targets explicitly:

```bash
prs init --yes --targets claude factory
```

PromptScript does not infer Copilot from `.github/workflows` and does not assign `AGENTS.md` to a
specific tool.

### 2. Define Your Policy

Open `.promptscript/project.prs` and customize:

```promptscript
@meta {
  id: "my-project"
  syntax: "1.5.0"
}

@identity {
  """
  You are working on a React application.
  Tech stack: TypeScript, React 18, Vite
  """
}

@standards {
  code: [
    "Use functional programming style",
    "Prefer hooks and composition patterns",
    "Write tests for all code"
  ]
}

@shortcuts {
  # Simple string → documentation only
  "/review": "Review code for quality and best practices"

  # Object with prompt: true → generates prompt files
  "/test": {
    prompt: true
    description: "Write unit tests"
    content: """
      Write unit tests using:
      - Vitest as the test runner
      - Testing Library for components
      - AAA pattern (Arrange, Act, Assert)
    """
  }

  "/refactor": {
    prompt: true
    description: "Suggest refactoring improvements"
    content: """
      Analyze the code and suggest refactoring improvements for better maintainability.
      Preserve behavior and explain each recommended change.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0NZgCsYjLPLES4i9hkKz5ARgoBWCgAZdrAL5ix3aZywQsi4Xrkhd-uKCAJrMAK6CGNQwggDuzNQA1hCsAOaCbJGCAEowGNqRaOQQjNgQbBS+ACpaOIJwAoyJslWKaDAAyozUEGhYdDl5BWYAHAMAap4wvgH2TqwuDRisUlFScD5BLFIwssi+EvIAqnAxYGGs2uWsGFCCaqnUpCQp6Q2KsPJ0B34ACtFgGDUQQ4ZjMRIbZZSQQsMjMOCea73bAcaisOBfH7yADqPQ4gg4DQ2YASkSgd2200CEgAumJ5otQdQsIwwlgNqIggBiQQdCBkWD1LA9NKCQBJhIIpMxWXwjB5MmwoIoZiAAPTRABuEBgsXkphAuS1OphzB2ghJwIAjmFbp5vFDBAAjeBYe5PK6MeD2Xw8gDyjs0BVinjqajIWFkwrCMQlqU4QOw8DdzHD5ugXqC8lVhJ0SE2EgkYb6keo0Z+Ozg3V68tY+txU0EF08BJdGOpBZY7Hc+tmQQLgnr+KbrpzGzCCLSiB+EmUgkmOciG1wMQXpdYrCB08Es5qDVeggAMhBHU9qN4LSa4Rv2Bi+wXZwBBJ-IrCo8QACgf1CeaRgAwf2j-nApzMgAlFi-iQb4DKZmqAL5FgCR6vmBZFhGBKltMd4VlWfTXPqHRhKkcYNII8HaAk+78moGowLK7L2P2nYcOwPZQXeEgPjcSoAF4rjgMSUpEKz1ERJGuuRiEiuk1HUMwtH0cSpLOq+QKCCQGApAIKQYI60B2pUHGCP88BArRTowDgGBaqSDpEOQmniEMdTRLCso7NCjBWb+hn9rM7bzA4IAODSDDuGe+BEKQ5AwFQtAgAwtG0Nc+BmMFQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### 3. Define Agent Capabilities

Add reusable skills, specialist agents, tool integrations, and automation to the same source:

```promptscript
@skills {
  code-review: {
    description: "Review code changes before merge"
    allowedTools: ["Read", "Grep", "Bash"]
    content: "Review correctness, security, tests, and maintainability."
  }
}

@mcpServers {
  issue-tracker: {
    transport: "stdio"
    command: ["node", "./tools/issues.mjs"]
  }
}

@agents {
  reviewer: {
    description: "Review pull requests"
    skills: ["code-review"]
    mcpServers: ["issue-tracker"]
    content: "Review the current diff against active requirements."
  }
}

@hooks {
  validate-types: {
    event: "post-tool-use"
    matcher: "Edit|Write"
    command: ["pnpm", "run", "typecheck"]
  }
}

@workflows {
  release: {
    description: "Prepare a validated release"
    content: "Run project quality gates and prepare release metadata."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCpOEZqCDQsCDYUkAAlFrbzWqkdHAxWdQMAIxgwZibeIWplvO6xKCgLaQAVZmZKsOQIyYkIunCQAHEmtAengCEMOBwIgF04sEWOxOFgxpNWu1atQmowsKx4HBHnAYIw3AMsI5Hhw4KZHosZCQMBBEqSMCtoCZHBR9rxCgUir4SIw0ABlGDUZqcqpxJRwNwwepYNSMUqczpAhRqVhwNCbcFPPHiEZ04HMEjEzzXCKsOowD4RCgAeiwF0qxv5grgFBIACs4AC4gyGcUNGDeTUmlDzBLeF1ur1+oNhqMnpDpvY3EdeE0AI7W0xq2TlI5wHVMfWNKbtJ01YIs9mc7m0DNWoUijBizl5g4gjjsCE5ma2HQYpraFVgMBidQk2VYMTwiDc2MwBMQJpaUy0kDOnyu3w4C6lT3BZoYKAQcTYCuONDwSX53gtMFjeV44Xm+puVHJ4lYRg4P0RACiKqwAB8AOqYg1z49dC1UJeBuEA0FYNASENEBqA8GCsQPJ80VKWt6QXJl+HMTZSjAY5zDXMdYB+GAjwOIMBiGEZWDGAAFN4MC2UQNy3HcOBkJpiLvAC6zYBtFVuDx7FcO00UHBNN2pXg+1xMRPGEmBMC2TiYBI7Z-DYjBZ3nAoQHyf4GDBahHHwIhSHIGAqFoEAGBLOBqPwVI9KAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

PromptScript compiles each capability where the configured target supports it. See
[Agent Platform](features/index.md) and the
[feature coverage matrix](testing/feature-coverage.md) for target-specific support.

### 4. Validate and Compile to Native Formats

Check the definition before anything is written. Strict mode turns warnings into errors, so
broken references and policy violations surface here instead of in generated files:

```bash
prs validate --strict
```

Transform your universal `.prs` definition into platform-specific optimization formats.

```bash
prs compile
```

Generated paths depend on the targets selected during `prs init` or declared in
`promptscript.yaml`. When GitHub, Claude, and Cursor are configured, their
default primary outputs are:

- `.github/copilot-instructions.md` (for GitHub Copilot)
- `CLAUDE.md` (for Claude Code)
- `.cursor/rules/project.mdc` (for Cursor)

#### Bundled PromptScript Skill

When you compile, PromptScript automatically includes a language skill for targets whose formatter
exposes a bundled-skill output path. This skill teaches supported AI coding agents how to read,
write, and troubleshoot `.prs` files.

To disable this behavior, add to `promptscript.yaml`:

```yaml
includePromptScriptSkill: false
```

### 5. Commit to Git

Review the generated diff, then commit your configuration and the generated files explicitly.
Your AI context is now version-controlled infrastructure.

```bash
git status
git diff
git add .promptscript/ promptscript.yaml CLAUDE.md .github .cursor
git commit -m "chore: initialize promptscript infrastructure"
```

## Quick Start: Migrating Existing Projects

Already have `CLAUDE.md`, `.cursorrules`, or `copilot-instructions.md`? Use AI-assisted migration to convert your existing instructions to PromptScript.

<!-- prettier-ignore -->
<div class="init-demo" id="migrate-demo">
<div class="init-demo__wrapper">
<div class="init-demo__terminal">
<div class="init-demo__header">
<span class="init-demo__dot init-demo__dot--red"></span>
<span class="init-demo__dot init-demo__dot--yellow"></span>
<span class="init-demo__dot init-demo__dot--green"></span>
<span class="init-demo__title">Terminal</span>
<button class="init-demo__replay" title="Replay animation">↻ Replay</button>
</div>
<div class="init-demo__output"></div>
</div>
</div>
</div>

**Key features:**

- **Auto-discovery** - Finds supported root and scoped AI instruction files
- **Skill installation** - AI-assisted mode installs the PromptScript skill for enabled targets
- **Non-destructive** - Preserves source instructions and existing `promptscript.yaml`

### 1. Start Migration

Run deterministic static migration:

```bash
prs migrate --static
```

This creates:

- `promptscript.yaml` - Compiler configuration
- `.promptscript/*.prs` - Deterministically imported instruction files
- `.promptscript/project.prs` - Entry point that composes imported files
- `.promptscript/skills/promptscript/SKILL.md` - Canonical PromptScript language skill
- Native copies of the `promptscript` skill for targets that support skills

Your existing AI instruction files remain untouched.

When `promptscript.yaml` already exists, static migration preserves it byte-for-byte, writes
imported modules under `.promptscript/migrated/`, and adds one idempotent `@use` to every effective
top-level or build-profile entry. No candidates means no writes. Run
`prs migrate --static --dry-run` to preview every path first.

For AI-assisted migration, generate a migration prompt and install the PromptScript skill:

```bash
prs migrate --llm
```

AI-assisted migration writes `.promptscript/migration-prompt.md` without changing existing
PromptScript sources. In non-interactive mode, the prompt is also emitted to stdout.
When AI-assisted migration is selected during `prs init`, the prompt is copied to the clipboard.
Start the AI agent in the project, paste the prompt, let it migrate the instructions, then review
the generated files and run `prs validate --strict` followed by `prs compile`. If copying fails,
copy the prompt from the terminal output instead.

### 2. Invoke the Migration Skill

Use your AI assistant to migrate existing content. The migration skill analyzes your files and generates proper PromptScript.

::::tabs
:::tab[Claude Code]

```bash
# Use the PromptScript skill
/promptscript

# Or describe what you want
"Migrate my existing CLAUDE.md to PromptScript"
```
:::
:::tab[GitHub Copilot]

```
@workspace Use the promptscript skill to migrate my existing instructions
```
:::
:::tab[Cursor]

```bash
"Use the PromptScript skill to migrate my existing instructions"
```
:::
:::tab[Antigravity]

```
"Migrate my existing AI instructions to PromptScript"
```
:::
::::

### 3. What the AI Will Do

The migration skill guides the AI through a structured process:

1. **Discover** - Find all existing instruction files:
   - `CLAUDE.md`, `CLAUDE.local.md`
   - `.cursorrules`, `.cursor/rules/*.mdc`
   - `.github/copilot-instructions.md`
   - `AGENTS.md`

2. **Analyze** - Read and classify content by type:
   - "You are..." → `@identity`
   - Tech stack info → `@context`
   - "Always/Should..." → `@standards`
   - "Never/Don't..." → `@restrictions`
   - `/commands` → `@shortcuts`

3. **Generate** - Create properly structured `.prs` files

4. **Validate** - Run `prs validate` to check syntax

### 4. Review and Refine

After migration, review the generated `.promptscript/project.prs`:

```bash
# Record a recoverable baseline before replacing existing instructions.
git status --short
prs validate --strict
prs compile --dry-run
prs diff --all --full
```

### 5. Compile and Replace

Make sure tracked files are committed and untracked or ignored instruction
files are backed up. After every conflict path and planned output is approved,
perform one controlled takeover:

```bash
prs compile --force
git diff -- .
prs diff --all --full
```

The Git diff must contain only approved source, configuration, and generated
replacements. The final PromptScript diff must be empty.

### 6. Clean Up (Optional)

Do not remove files configured as PromptScript target outputs. Archive only
obsolete instruction sources that are not configured outputs and whose content
is preserved in `.prs` files.

:::tip[Keep Original Files During Transition]
You don't have to delete original files immediately. Run both systems in parallel until you're confident the migration is complete.

See the [Migration Guide](guides/migration.md) for backup, takeover, tracking,
and rollback details.
:::

### Migration Example

**Before** (CLAUDE.md):

```markdown
# Project

You are a Python developer working on a FastAPI service.

## Stack

- Python 3.11, FastAPI, PostgreSQL

## Rules

- Write type hints for all functions
- Use async/await for I/O

## Don'ts

- Don't commit .env files
```

**After** (.promptscript/project.prs):

```promptscript
@meta {
  id: "api-service"
  syntax: "1.5.0"
}

@identity {
  """
  You are a Python developer working on a FastAPI service.
  """
}

@context {
  languages: [python]
  runtime: "Python 3.11"
  frameworks: [fastapi]
  database: "PostgreSQL"
}

@standards {
  code: [
    "Write type hints for all functions",
    "Use async/await for I/O operations"
  ]
}

@restrictions {
  - "Don't commit .env files"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgMaCAFo4MagDcIjGPLES4AT3YZCs+QEYKAVgoAGPawC+Ysd2mcsELIeH65IHqB4oIAmswAroIY1DDRggAKhrhsglIwGjBQzGjqggDuzNQA1hCsAOaCqUIAYhhwWACCCQCSgmqa2jAU-kGOLqxuLOxEWH4hUBgVERjl8LLIaMk4bAC6-tQR7BB85iBJKeIAzBQWFo4SYNSkMIUlcAtg9QJK6yFS2BgARvUwewnMBrlWIAZQAigAZfquVjcBpTD7UKRwcYSFjpBb+CTyADq1G8cR8uUEODKWBRYCK0SgUEEYC2jC8bDg8joWICAFU1NEjKxGAB6DD5DDeOlUlr8gDyVVy1yZrBZwQkbwGbliDXxjIgzNRgmUAQAImwAORjFgkEiiiicDR06DwfogJyrBieaiGfBEUjkbo0eggTK0bWsfAWJ1AA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

For detailed migration guidance, see:

- [Migration Guide](guides/migration.md) - Complete manual migration reference
- [AI Migration Best Practices](guides/ai-migration-best-practices.md) - Guidelines for AI-assisted migration

## Project Structure

After initialization, your project will have:

```
your-project/
├── .promptscript/
│   └── project.prs                    # Your instructions
├── promptscript.yaml                  # Configuration
├── .github/
│   ├── copilot-instructions.md        # Generated (main file)
│   └── prompts/                       # Generated (multifile mode)
│       ├── test.prompt.md
│       └── refactor.prompt.md
├── CLAUDE.md                          # Generated
├── .cursor/
│   ├── rules/project.mdc              # Generated
│   └── commands/                      # Generated (Cursor 1.6+)
│       ├── test.md
│       └── refactor.md
└── .agent/rules/project.md            # Generated
```

## Configuration

The `promptscript.yaml` file controls compilation:

```yaml
id: my-project
syntax: "1.5.0"

# Input settings
input:
  entry: .promptscript/project.prs

# Output targets
targets:
  # GitHub Copilot - multifile generates .github/prompts/*.prompt.md
  - github:
      version: multifile

  # Claude Code
  - claude

  # Cursor - modern generates .cursor/commands/*.md
  - cursor

  # Antigravity
  - antigravity

# Optional: Registry for inheritance
registry:
  path: ./registry
  # Or remote: https://github.com/your-org/promptscript-registry
```

:::tip[Output Versions]
Use `version: multifile` or `version: full` to generate separate prompt/command files.
Without it, shortcuts with `prompt: true` will only appear in the main file.
:::

### Version Support

PromptScript supports multiple format versions for tools that have evolved their configuration format:

| Tool           | Version     | Output Path                                | When to Use                        |
| -------------- | ----------- | ------------------------------------------ | ---------------------------------- |
| GitHub Copilot | simple      | `.github/copilot-instructions.md`          | Single file                        |
| GitHub Copilot | multifile   | + `.github/instructions/*.instructions.md` | Path-specific rules with `applyTo` |
| GitHub Copilot | full        | + `.github/skills/`, `AGENTS.md`           | Skills and custom agents (default) |
| Claude Code    | simple      | `CLAUDE.md`                                | Single file                        |
| Claude Code    | multifile   | + `.claude/rules/*.md`                     | Path-specific rules                |
| Claude Code    | full        | + `.claude/skills/`, `CLAUDE.local.md`     | Skills and local config (default)  |
| Cursor         | (modern)    | `.cursor/rules/project.mdc`                | Cursor 0.45+ (default)             |
| Cursor         | legacy      | `.cursorrules`                             | Older Cursor versions              |
| Antigravity    | simple      | `.agent/rules/project.md`                  | Plain Markdown (default)           |
| Antigravity    | frontmatter | `.agent/rules/project.md`                  | With activation types              |

```yaml
targets:
  # GitHub Copilot with path-specific instructions
  - github:
      version: multifile # Enables .github/instructions/*.instructions.md

  # Claude Code with skills support
  - claude:
      version: full

  # For older Cursor versions
  - cursor:
      version: legacy

  # For Antigravity with activation types
  - antigravity:
      version: frontmatter
```

## Manage Hooks

PromptScript has two separate hook systems:

| System | Purpose |
| ------ | ------- |
| `@hooks` in `.prs` | Compile portable lifecycle policy into target-native hook files |
| `prs hooks install` | Recompile `.prs` after AI edits and protect generated files |

`prs init` installs hooks for supported detected targets by default. Pass `--no-hooks` during
initialization to skip them.

Use the hook command to reinstall hooks, add hooks after initialization, or target one tool:

```bash
prs hooks install
```

PromptScript detects which AI tools are present in the project and writes the appropriate hook configuration for each one. You can also target a specific tool:

```bash
prs hooks install claude    # Claude Code only
prs hooks install cursor    # Cursor only
```

Supported tools: Claude Code, Factory AI, Cursor, Windsurf, Cline, Copilot, Gemini CLI.

For tools that do not support hooks, use `prs compile --watch` as an alternative.

See [Hooks and Workflows](features/automation.md) for lifecycle policy and the
[Hooks Guide](guides/hooks.md) for source recompilation, output protection, and
troubleshooting.

## What's Next?

<div class="ref-list">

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
