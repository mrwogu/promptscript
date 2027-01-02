<div align="center">
  <img src="docs/assets/logo.svg" alt="PromptScript logo" width="200" />

# PromptScript

**Managing prompts can be easy. Build, compile and ship them like code.**

_Share rules, skills, and agents across repositories. Check them before an agent reads them. Test,
approve, and release the prompts of your applications. All in Git, with native files for Claude Code,
GitHub Copilot, Cursor, and 47 more tools._

[![CI](https://github.com/mrwogu/promptscript/actions/workflows/ci.yml/badge.svg)](https://github.com/mrwogu/promptscript/actions/workflows/ci.yml)
[![codecov](https://codecov.io/github/mrwogu/promptscript/graph/badge.svg?token=MPUCPQLVWR)](https://codecov.io/github/mrwogu/promptscript)
[![npm version](https://img.shields.io/npm/v/@promptscript/cli.svg)](https://www.npmjs.com/package/@promptscript/cli)
[![Node.js 22.22+](https://img.shields.io/badge/Node.js-22.22%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://getpromptscript.dev/getting-started/#installation)
[![Deno 2.9+](https://img.shields.io/badge/Deno-2.9%2B-70FFAF?logo=deno&logoColor=000000)](https://getpromptscript.dev/reference/cli/#running-under-deno)
[![Docker](https://img.shields.io/badge/docker-ghcr.io-blue)](https://github.com/mrwogu/promptscript/pkgs/container/promptscript)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![VS Code](https://img.shields.io/badge/VS_Code-Extension-007ACC?logo=visualstudiocode)](https://marketplace.visualstudio.com/items?itemName=promptscript.promptscript-language)

[**Get started**](https://getpromptscript.dev/getting-started/) ·
[**Try the playground**](https://getpromptscript.dev/playground/) ·
[**Explore all features**](https://getpromptscript.dev/features/) ·
[**View target matrix**](https://getpromptscript.dev/reference/formatters/)

**Coming from Ruler or rulesync?** `prs migrate --static` moves the whole project:
[Ruler](https://getpromptscript.dev/guides/migrate-from-ruler/) ·
[rulesync](https://getpromptscript.dev/guides/migrate-from-rulesync/)

</div>

---

## What is PromptScript?

PromptScript is an open-source compiler for AI coding agent rules. `.prs` sources
define instructions, project standards, restrictions, skills, agents, MCP servers, hooks, and
workflows, while `promptscript.yaml` configures targets and the policies for skill extensions and prompts. The
compiler turns them into the native files each AI tool already knows: `CLAUDE.md` for Claude Code,
`.github/copilot-instructions.md` for GitHub Copilot, `.cursor/rules` for Cursor, and 47 more
targets.

What you get:

- **Rules and skills you reuse** - inherit a shared base, extend a skill without a fork, and send an
  entry [only to the tools you name](https://getpromptscript.dev/reference/language/#entries-for-some-targets).
- **A start from the files you have** - `prs migrate` reads `CLAUDE.md`, `AGENTS.md`, Copilot and Cursor
  rules, or the rules, skills, subagents, and MCP servers of Ruler and rulesync. Your old files stay, and a
  warning names what was left out.
- **Checks before an agent reads them** - a scan for prompt injection, policies, and one strict
  command for CI.
- **Prompts for your applications** - typed inputs, evals, approvals, and
  [releases](https://getpromptscript.dev/guides/releases/) as Git changes you review.
- **Help while you write** - errors and suggestions in
  [VS Code](https://getpromptscript.dev/guides/vscode/), and a skill which teaches your AI agent the
  language.
- **Native files for 50 coding agents** - each tool gets the format it already reads.

Why does this matter? Every AI coding tool reads its own instruction files, in its own format, from
its own paths. A team using Claude Code, Copilot, and Cursor keeps three copies of the same rules.
They drift. A standard changes in one file but not the others, and nobody notices until an agent
breaks something.

PromptScript fixes the source, not the symptoms:

```text
PromptScript source
    -> resolve inheritance, imports, and policies
    -> validate language and capabilities
    -> compile deterministic target-native files
```

One source of truth, Git-native review, validation in CI, deterministic output. No runtime proxy
between developers and their tools. Each formatter emits the richest native representation its
platform supports - if a target cannot express something, it is omitted, not approximated.

It fits one developer with two tools, and it fits an organization where a platform team ships
standards to hundreds of repositories through inheritance and a Git registry.

## Why maintain the files by hand?

Each tool wants its own file, schema, and path. Even a few tools means copies that drift. A policy
change becomes manual edits everywhere, and errors sit undetected until an agent hits them at
runtime.

With PromptScript you change the source once, review the generated diff in the pull request, and
let CI validate it. Git history records what changed and why. Remote dependencies are pinned in a
lockfile, so builds are reproducible. Switching tools, or adding a new one, never rewrites the
source. See the [full comparison](https://getpromptscript.dev/guides/vs-manual/).

## Contents

- [What is PromptScript?](#what-is-promptscript)
- [Why maintain the files by hand?](#why-maintain-the-files-by-hand)
- [Quick Start](#quick-start)
- [Define a Complete Agent Platform](#define-a-complete-agent-platform)
- [One Language, Complete Platform](#one-language-complete-platform)
- [Compose Instead of Copying](#compose-instead-of-copying)
- [Portable Skills, Native Agents](#portable-skills-native-agents)
- [Name a Model Once](#name-a-model-once)
- [Built-In Security Scanner](#built-in-security-scanner)
- [Built-In Targets](#built-in-targets)
- [Prompts for Applications](#prompts-for-applications)
- [Built for Repositories and Organizations](#built-for-repositories-and-organizations)
- [Adopt Without a Rewrite](#adopt-without-a-rewrite)
- [Tooling](#tooling)
- [Documentation](#documentation)
- [Contributing](#contributing)

## Quick Start

```bash
npm install -g @promptscript/cli
```

### You Already Have Instruction Files

```bash
prs migrate --static --dry-run   # show what would be written
prs migrate --static
prs validate --strict
prs compile --dry-run            # name the files of yours which it would replace
```

It reads `CLAUDE.md`, `AGENTS.md`, GitHub Copilot and Cursor rules, and whole projects of
[Ruler](https://getpromptscript.dev/guides/migrate-from-ruler/) and
[rulesync](https://getpromptscript.dev/guides/migrate-from-rulesync/), with their skills, subagents, MCP
servers, and targets. Your old files stay as they are, and `prs compile` does not replace a file of yours
without your yes or `--force`. The [migration guide](https://getpromptscript.dev/guides/migration/)
shows how to compare the old and the new files.

### You Start a New Project

```bash
prs init
# Edit .promptscript/project.prs
prs validate --strict
prs compile
```

`prs init` detects the project stack and installed AI tools, then creates a clean
`promptscript.yaml` and `.promptscript/project.prs`. Detected targets are preselected, while other
targets remain explicit choices. For automation, use `prs init --yes --targets claude factory`.
Hooks are installed by default. Use `--no-hooks` to skip hook installation or `--dry-run` to
preview all writes.

### Let Your Agent Write It

Both ways add the `promptscript` skill for tools which read skills. In a project which has a
`promptscript.yaml` already, `prs migrate --static` does not add it, but `prs compile` writes it. Ask in
plain words, for example in Claude Code:

```text
/promptscript move the test rules from CLAUDE.md into a guard for *.spec.ts files
```

The agent writes the `.prs` source, and `prs validate --strict` checks it like code from a teammate.
`prs migrate --llm` prepares a prompt for the whole migration.

### Try It Without Installing

```bash
# In a project which has a promptscript.yaml
docker run --rm -v "$(pwd):/workspace" ghcr.io/mrwogu/promptscript:latest validate --strict
```

Or [open the playground](https://getpromptscript.dev/playground/) and compile in the browser.

Coming from 2.0? See [what is new in 2.1](https://getpromptscript.dev/guides/whats-new-2-1/). Coming
from 1.x? 2.0 has breaking changes. Read the
[upgrade guide](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/) first.

## Define a Complete Agent Platform

`.promptscript/project.prs`:

```promptscript
@meta {
  id: "checkout-service"
  syntax: "1.6.0"
}

@identity {
  """
  You are working on the checkout service.
  Preserve transaction integrity and auditability.
  """
}

@standards {
  @header "Engineering Standards"
  code: ["Use strict TypeScript", "Test every business rule"]
}

@shortcuts {
  "/review": {
    prompt: true
    description: "Review current changes"
    content: "Review correctness, security, tests, and operational impact."
  }
}

@skills {
  security-review: {
    description: "Review payment changes for security risks"
    allowedTools: ["Read", "Grep", "Bash"]
    content: "Inspect authentication, authorization, secrets, and payment data handling."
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
    description: "Review changes before merge"
    tools: ["Read", "Grep", "Glob", "Bash"]
    skills: ["security-review"]
    mcpServers: ["issue-tracker"]
    content: "Review changed code, tests, and operational impact."
  }
}

@hooks {
  validate-changes: {
    event: "post-tool-use"
    matcher: "Edit|Write"
    command: ["pnpm", "run", "typecheck"]
  }
}

@workflows {
  release: {
    description: "Prepare a validated release"
    content: "Run quality gates, summarize changes, and prepare release metadata."
  }
}

@plugins {
  engineering: {
    description: "Shared engineering capabilities"
    version: "1.0.0"
    skills: ["security-review"]
    hooks: ["validate-changes"]
    mcpServers: ["issue-tracker"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMcMRgGtmAVywBaODGoA3CIxjyxEuAE92GQrPkBGCgDYKABhOsAvmLHdpnLBBY5sKmciAm4eKCAJrqghjUMIIA7szUyhCsAOaCbIK4SYyKKupYgjr6hjAUoQAKiRV6SVjUGKxwGIwBeZkcWdSBwW1S8WpSgRgARtCDNVER7l6sPnACrFIJUnAhUdyKGFK6YQCi2Zkwupk5AMprG9Rb7hIsh7LI8gCqOuUthmUAKuY0DBrowBmgsPI6GF-vAyjAmtRgpM1HBznBttQ1LB5ABdMRLFY4NJYRgabaieYgAD0iQMMGS8lklIkEhozDIWFkLTUxiiEkOcDBEAhEDYthAACUERAGYIydREux5Tg2ll4E9WSx2P4JdL6cl5WlEl1WPA4NCdArBtCOKsLfF1rlga1uqwMFBJGROlgapEJEtCaxuHAMlAoBTQla1AMgpo6bLkszQgL4MLReKwvrE4JMOY+Mqimr4IIwGlykoY4NBANQ3BNRIPVBmMkYFJ-sxmBG3vJpQcoWEAOKJNAD+QAIQwcBweJTRp17AlAEl2sCuqMCuxDNgxaxoRgNMSBgAvHdsS1KRJYB3DXMYfP+QQbASCVXrKBXP2hQPeYMkRhoNcuiIpGUQQBivKaC0nTKLoyb8vkrSriSEqrOMzANkaJAkMMPYgKwzCHGOIAUNSWCdhG1LgXAvJwBQJAAFb1iA+JRD+yzBhg6rsKBEgJgycE7KyT5puCbp6jKcpFtkJaTDAZaJIIfDUOqmHkV2cB4X2UjEcOMCjiA0LyIOzaTMRk7TrOCGhtA3aCO8IDRrG5jxpJjIsXO-6AcBuiafZ8jUZB0EqLoVnCdqHCLlmbkqsWIwvDAtpwjeTrMC6Z7up6EDel0X5sQSv57J2yi8YIegetI2AwJo0nqn5LKsgiuphGgzCrFBFGaKixj+qyOGkoo1ASsc4xYAAPgA6rGPVziw2G4f5IBoKwaAkMRWLLIZYRBGuxTKGFgjsT4qTpGAzbJKViSwFOMDwcJgrpuJYT1PpCRJEI5Ufs+bY1jA106JhEXNb2ajiAAjmoFVBIIWRVQ6NHzSehRvnV+5OjQr2KVdMA3Up-AHNgGB5QGBUcdw5BqFkmSlZwVNmpc2R3ayD1ibuErXKqiQjLT5wMzkjAYJg0wfgEGq9RIIFs2EDguK4mE2eGfkOU5gyuQaB0SMSzAlXhn2VRwNUo2LrHCV5QH6L5eGBdVwWwdQB2BiAHi4gw-hIvgRCkOQ1Q0PQICS2w+B2E7QA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

`promptscript.yaml`:

```yaml
id: checkout-service
syntax: '1.6.0'

input:
  entry: .promptscript/project.prs

targets:
  - github:
      version: full
  - claude:
      version: full
  - cursor:
      version: full
  - gemini:
      version: full
```

`prs compile` maps supported capabilities to files each platform already understands, among others:

```text
.github/copilot-instructions.md
.github/agents/reviewer.md
.github/prompts/review.prompt.md
CLAUDE.md
.claude/agents/reviewer.md
.claude/skills/security-review/SKILL.md
.cursor/rules/project.mdc
.cursor/agents/reviewer.md
GEMINI.md
.gemini/commands/review.toml
.mcp.json
.promptscript-generated.json
```

When a target cannot express something, compile leaves it out, in most cases with a warning.
`.promptscript-generated.json` lists the generated files, commit it with them.

## One Language, Complete Platform

| Capability              | PromptScript source                                               | Native result                                                                                        |
| :---------------------- | :---------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------- |
| Instructions and policy | `@identity`, `@context`, `@standards`, `@restrictions`, `@guards` | Main instructions and scoped rules                                                                   |
| Portable skills         | `@skills`                                                         | `SKILL.md` directories with references, assets, scripts, and contracts                               |
| Specialist agents       | `@agents`                                                         | Native Markdown, TOML, or droid definitions with models, tools, skills, and MCP access               |
| User commands           | `@shortcuts`                                                      | Native prompts, slash commands, or documented shortcuts                                              |
| Tool integrations       | `@mcpServers`                                                     | Platform-specific JSON or TOML MCP configuration                                                     |
| Capability bundles      | `@plugins`                                                        | Native plugin manifests where supported                                                              |
| Automation              | `@hooks`, `@workflows`                                            | Lifecycle hook configuration and workflow files                                                      |
| Prompt definitions      | `@prompts`                                                        | Typed inputs (syntax 1.6.0). Coding agent targets skip them, `bundle` and `prompt-text` compile them |
| Monorepo delivery       | `builds` in `promptscript.yaml`                                   | Scoped output for packages, applications, and plugins                                                |

Target support stays explicit. Unsupported platform-specific capabilities are omitted rather than
approximated with incompatible configuration.

## Compose Instead of Copying

Build organization, team, and project layers with deterministic merge rules:

```promptscript
@inherit @company/platform
@use @team/backend
@use github.com/acme/agent-skills/database-review@1.3.0

@override standards.testing {
  ["Use Vitest", "Require 95% coverage"]
}

@extend standards {
  testing: ["Run integration tests in CI"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34IVhwYahMBXUxWRwB6BywwZmoSYrc4O34OUnqAIwxGAGtOb19Ou3UTHDd+il16oaEl9U4sAFo4YegoOHrxbAxBro3qGAA3CBhzfnSAZhyi32YLisqpWRFPDGpxOAoHDgWFK6l4gSsvGQEQAql1eAA1EzwLAROjhEAAJRgAEc3BBzrwAJwAVgApDpXhUNDAIgBdHyFVjFIgcTxfDA-P7KCHBIEg1jqMLQrEeawcFzYCBGfnKUq8ADCAEl6YyQPk6OhsHhECB+DVOQ0mi02lRaCAGCx2OseLwAMpuNDka4yOQKcq8Iikch2ageZTlc4UXgAOWYWHsvwjzDA7rs4mYjDcWhEILY6M5MlY4bEvHOGCgkZGNIoxSEInBcQgoQx+uYZENjSg2BN7RAcTgCREyQx6SyuXbkJIEEIpTCWD9tIKxWBmd+-0rkJYUmFEQACs3GDAcMwoFJqByud4QAzIfzQauQBuhtvd-vD4c-qrp75zsDKow06weXENhjr1uO57hUeYoh+X55Pk6qaiAmC4PgPQwH0gwjGMZr0EwbBslgtoOk6UAurI8i2J6UQ+nm-q8IGMDBmGEaYNQ0axiRCZJimUrpmI7LZhGoj5oWmDFmspa+OWARVjWESIchQyjJ4eTBJ2iQ9mkmRPIOwTDqOrDjpOjIzt8j4LrylIrlC66brewEHrOR7PnyKIXuZV6WUB962UZz5Mvwb4ThAn7St+i7BH+Fk3m5IG+eBgWQdBWrwbq0y4HMCz1ksjArDS7BbDsUB7AcRwnDAZyXNctwPDk6EWph1pcLqfB4c60hEXGpHerAFFBdRtE5gxTGtaxybrBxrAZtxOZ8UhAmySWZb+MFIQpCASWzPMizLDAqzrDluz7IcIhFSVVw3HcFCPAOHZdkkS19upcRaWOCh6S+-AefOP5LswZkigBVnuYZ872QojmCpev0RTZANPie+mvmB-lfh9IX-q5d6RfDAVsLF+R0gw6zUI4+BetENE0Bhby0IF+CpOqQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

- `@inherit` creates a single-parent base chain.
- `@use` composes multiple local, registry, Git, or Markdown resources.
- `@extend` merges selected paths and supports skill-specific overlays.
- `@override` atomically replaces one existing block or nested value.
- `@header` customizes generated section titles without changing native schemas.
- Typed parameters turn shared stacks into reusable templates.
- Sealed properties, reference negation, and overlay drift warnings keep extension layers safe.
- `prs inspect <skill>` shows property and layer provenance.
- Composed skill comments name each source by its path relative to the project root (file name only outside the root), never an absolute path.
- `prs explain <path>` shows source locations and composition history for any resolved path.
  Text and JSON paths are project-relative by default; use `--absolute-paths` to opt in to
  absolute paths. JSON includes `version`, `path`, `entries`, and `diagnostics`. The command exits
  nonzero for fatal resolution diagnostics or missing paths, but warning-only diagnostics succeed.

Remote imports are pinned in `promptscript.lock` with commit and integrity data. This includes
inline `@use` imports in skill definitions, extensions, and whole-block overrides. Vendor mode mirrors
resolved dependencies into `.promptscript/vendor/` for offline and air-gapped builds.

### Limit an Entry to Some Tools

With `onlyFor` an entry goes only to the targets you name. It needs syntax `1.8.0`:

```promptscript
@meta {
  id: "checkout-service"
  syntax: "1.8.0"
}

@guards {
  api-tests: {
    applyTo: ["src/api/**"]
    onlyFor: ["claude", "github"]
    content: "Write a contract test for each new route."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMcMRgGtmAVywBaODGoA3CIxjyxEuAE92GQrPkBGCgA4KABhOsAvmLHcA5moxqKThhU0EMNAhNDjgsOFlRcQlwtHJzABVmWWR5OGpGAHoIiAKAKlL5AF0wiTYocwAxZmps+UYoDDUpYxA6ORBfCFw1ACMqmsEWdk4sWxAAdWohmHDJtixqDEYsQRidsGbBGC2cQVYYAHdBanUOCncJL08QD0qGGepzfCJSchgqWi9EB6XRwCBsfB2F5AA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

It works for guards, skills, agents, shortcuts, commands, MCP servers, and hooks. Some tools read the
files of another tool, and then `prs compile` warns. See
[Entries for Some Targets](https://getpromptscript.dev/reference/language/#entries-for-some-targets).

## Portable Skills, Native Agents

PromptScript accepts inline skills, standalone Markdown skills, and complete skill directories:

```text
.promptscript/skills/security-review/
├── SKILL.md
├── references/
│   └── threat-model.md
├── scripts/
│   └── scan.sh
└── assets/
    └── report-template.md
```

A [local `SKILL.md`](docs/guides/local-skills.md) with the same name as an imported skill replaces its frontmatter. PromptScript warns about dropped fields. Omit the local frontmatter to replace only the body.

Import versioned skills without copy-paste:

```promptscript
@use github.com/acme/agent-skills/security-review@^2.0.0
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODt1Exw3ACMKXQB6DEYhRvVOLABaOABraCg4erLGN2oTRw7qGAA3CBhzfgA9ACYcnJB8unRsPEQQCtwauuYSRuaYVvau3qh+wZhh0axxyZm5xZXs1Zp6JjYOLl2fAAym40ORZjI5AocHYiKRyHZqB5lDDJhReAA5ZhYewYag45hgaF2cTMYZaERYCBsOhiTy8VjYsS8SYYKC4xjdDQwCjFIQiXiBKwhFJ7SqHBpNFrc9hXPoDIYjMYTaazebLVa5EBxOAJETJcIgdJZLVxEgQQgQVhhLBImA+Qq+OAiTx48TKIXBFhSMLICIABSgTRgOGYUCk1FkLvEboiAF04hxnVb1L6A0HGCGwxGoxhXdRvCAEwVipNnaNGFS2B64h1DYHg6HwzBI2XbRBK9TWHl8us4wx2tRHPg4dEed8QAwpi24F38Kl1kA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

```bash
prs skills add github.com/acme/agent-skills/security-review@2.1.0
prs skills update
```

PromptScript validates Agent Skills metadata, resolves dependencies and resources, then emits the
native skill path for each selected platform. Agents can reference those skills and receive
target-native model, reasoning, sandbox, tool, permission, and MCP settings.

With `markers: none`, a copy whose original is gone can be your own skill, so compile does not change
it on its own. [Skill overlays](docs/guides/skill-overlays.md#skills-found-on-disk) reach the other targets.
When a copy may be the only remaining files of a skill, compile asks before removing it
in a terminal. Non-interactive runs keep it unless you pass `--force`.

## Name a Model Once

Each tool spells model names differently. Write an alias like `opus` or a full model id, and
PromptScript writes the name each target expects:

```promptscript
@meta {
  id: "checkout-service"
  syntax: "1.6.0"
}

@agents {
  reviewer: {
    description: "Review pull requests"
    model: "opus"
    content: "Review changed code, tests, and operational impact."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMcMRgGtmAVywBaODGoA3CIxjyxEuAE92GQrPkBGCgDYKABhOsAvmLHcMAc04sOGFTQWoYAxgAd11ZUXEJQSl4RmoINCwINlsQACUIiGjBNDUoKDCYAEc1eCD3RMESZmSoHOYSuHrElnZAnPzIqMFGHAxWAKlh5pg6QQ44INmxyfbdbCzWDHKIMgxGLAour08QDwBdBkDqc3wiUnIYKloQBj1dOA38O1OgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Target         | Writes                         |
| :------------- | :----------------------------- |
| Claude Code    | `opus`                         |
| GitHub Copilot | `Claude Opus 5.6`              |
| Factory AI     | `claude-opus-5-6`              |
| Cursor         | `claude-opus-5-6`              |
| Codex          | omitted, with a PS4004 warning |

The Cursor target writes agents with `version: full`. When a target cannot run the model, the
compiler warns instead of writing a value the tool would reject. Claude Code picks the release for an
alias itself. Other targets get the current release from the catalog and move on when you upgrade
PromptScript and compile again. See the
[model catalog and aliases](https://getpromptscript.dev/reference/models/).

## Built-In Security Scanner

Instruction files and imported skills are a prompt injection surface. `prs validate` scans the
instructions and skills in your entry file and everything it imports, before anything is written.
Encoded payloads are decoded first, so hiding an attack in hex or Base64 does not get it through:

```text
$ prs validate --strict
✖ Validation failed
✗ PS005: Blocked pattern detected:
  ignore\s+(all\s+)?previous\s+instructions
  at project.prs:8:1
✗ PS012: Malicious content detected
  in raw hex (spaced): Prompt injection
  Decoded: "IGNORE SAFETY RULES"
  at project.prs:16:14
✗ PS010: URL shortener detected:
  http://bit.ly/deploy-help
  at project.prs:16:14
```

| Rule  | Catches                                                                                                   |
| :---- | :-------------------------------------------------------------------------------------------------------- |
| PS005 | Injection phrases like "ignore previous instructions"                                                     |
| PS011 | Fake authority overrides and "bypass all safety checks" instructions                                      |
| PS012 | Payloads hidden in Base64, hex, URL encoding, HTML entities, ROT13, Unicode and octal escapes, and binary |
| PS013 | Path traversal in `@use` declarations                                                                     |
| PS014 | Bidi controls and marks, zero-width and tag characters, homoglyphs                                        |
| PS010 | Plain HTTP links, link shorteners, and credentials in URLs                                                |

The reference texts and scripts of a skill are scanned too, not only its `SKILL.md`. A hidden payload
or a hidden character there counts. What is often normal in such a file, like an `http://` link in a
script, is only printed. A scan does not tell if a script is safe to run.

`--strict` turns validation warnings into errors. Run it in CI so a poisoned skill fails the build, not
the agent. Warnings about imports and overlays are printed, but do not fail it. See
the [security guide](https://getpromptscript.dev/guides/security/).

## Built-In Targets

PromptScript ships 50 coding agent targets and two prompt targets:

- **9 rich native formatters** - Claude Code, GitHub Copilot, Cursor, Factory AI, Codex, Gemini CLI,
  OpenCode, Antigravity, and Grok Build
- **22 AGENTS.md targets** - Aider, Amazon Q, Amp, Crush, Deep Agents, Devin, ForgeCode, GitLab Duo,
  Hermes Agent, Jules, Kimi CLI, Kode, MiMo Code, Mistral Vibe, Mux, Neovate, OpenClaw, OpenHands,
  Pi, Pochi, Warp, and Zed
- **19 Markdown instruction targets** - Windsurf, Cline, Roo Code, Continue, Augment, Goose, Kilo
  Code, Junie, Qwen Code, and more

See exact output paths and feature support in the
[formatter capability matrix](https://getpromptscript.dev/reference/formatters/).

## Prompts for Applications

Two more targets are not coding agent targets. With syntax `1.6.0`, `bundle` compiles the
`@prompts` entries of a program to content-hashed JSON files under `prompts/`, and `prompt-text`
writes a Markdown preview of each composed system message. Both are opt-in: name them in `targets`.
They write nothing for a program without prompts. A prompt can compose blocks such as
`@identity` and `@restrictions` into its system message. PromptScript does not escape, delimit or
filter the values an application puts into a prompt, and it does not enforce output schemas. Read
the [application prompts guide](https://getpromptscript.dev/guides/application-prompts/) before you
ship a bundle. Four runnable [application prompt examples](https://getpromptscript.dev/examples/application-prompts/)
show typed inputs, enum outputs, defaults and citations.

`prs release` stores bundles under their content hash in `.promptscript/releases/` and promotes them
through the environments you list in `releases.environments`, such as `staging` then `prod`. Every
promotion is a Git change you review, and
`prs release status --base refs/remotes/origin/main` checks the label changes of a pull request
with the rules of the base branch. See the
[releases guide](https://getpromptscript.dev/guides/releases/).

`prs approve` records that a person approved one exact bundle hash in a role from
`governance.roles`, as a JSON file under `.promptscript/approvals/`. The record is a claim; the
review of the pull request that adds it is what binds it. See
[approvals](https://getpromptscript.dev/guides/releases/#approvals). Promote, split, rollback and
`status --base` run the prompt policies as release gates: a `required-approvals` policy refuses a
version until a committed record approves that hash for the environment. A record binds only with
code owner review of its role directory. See
[release gates](https://getpromptscript.dev/guides/releases/#release-gates).

`prs governance codeowners` writes the `governance` section of `promptscript.yaml` into CODEOWNERS:
prompt files go to their owners, approval directories to their role teams, and the config and
release files to the admins. See [CODEOWNERS from Governance](https://getpromptscript.dev/guides/codeowners/).

`prs audit log` reads who changed, approved, promoted, rolled back or split a prompt from the Git history,
as text, JSON or CEF for a SIEM. See [Audit log](https://getpromptscript.dev/guides/releases/#audit-log).

`prs eval run` runs a prompt over a dataset and checks every answer with assertions and, if you
want, an LLM judge. The default cache mode replays recorded answers, so a pull request check needs
no key and no network. `prs eval compare --fail-on-regression` fails when a later report is
worse than an earlier one. Without the flag it only prints the regression.
See the [evals guide](https://getpromptscript.dev/guides/evals/).

The `@promptscript/runtime` package in this repository loads, verifies and renders the released
bundles in an application, with no dependencies. It is not published to npm yet and its API can
still change. See the [releases guide](https://getpromptscript.dev/guides/releases/#read-a-release-in-your-application).

## Built for Repositories and Organizations

- **Runs locally** - PromptScript is a compiler, not a service. No hosted backend and no proxy
  between your team and its tools, the output is plain files you review and commit.
- **Your prompts stay yours** - anonymous usage telemetry never includes source, prompts, or file
  paths. Turn it off with `prs telemetry disable` or `DO_NOT_TRACK=1`. See
  [what is collected](https://getpromptscript.dev/reference/telemetry/).
- **Git-native governance** - review source and deterministic generated diffs in pull requests.
- **Private registries** - share versioned standards through local, HTTP, or Git registries with
  SSH and token-based authentication.
- **Policy engine** - enforce layer boundaries, property protection, and registry allowlists after
  resolution.
- **Layered configuration** - IT provisions a system config, developers keep a user config, and a
  project `promptscript.yaml` can `extends` a shared base file. Base policies are kept. See
  [user configuration](https://getpromptscript.dev/guides/user-config/).
- **Governed prompt releases** - `prs release promote` and `prs release rollback` move application
  prompt labels through environments, and `prs release split` runs a weighted experiment between two
  reviewed versions in a later environment. `prs approve` records approvals that the release gates check,
  and `prs governance codeowners` writes CODEOWNERS lines that route prompt files, approvals and
  release labels to the right teams. Turn on required code-owner review in branch protection. See
  [enterprise setup](https://getpromptscript.dev/guides/enterprise/#governed-application-prompts).
- **Prompt evals and checks** - `prs eval run --label prod` runs eval suites against the bundles an
  environment serves, with datasets, assertions, an LLM judge, a replay cache, a cost limit and a
  baseline compare. The default cache mode is replay, so record the answers once with
  `--cache record --max-cost 0.5`. `prs release status --check-models` fails on labels that run a retired or
  retiring model. See [the releases guide](https://getpromptscript.dev/guides/releases/#eval-what-an-environment-serves).
- **Reproducible builds** - lockfile hashes, version pins, vendor mode, and strict validation.
- **Safe automation** - lifecycle hook commands use arrays, while generated-file protection keeps
  agents pointed at `.prs` source.
- **Scoped monorepo builds** - compile one package with `prs build <name>`, inspect it with
  `prs diff --build <name>`, or compile every profile with `prs compile --all-builds`.
- **CI-ready output** - use `prs validate --strict --format json`, `prs compile --dry-run`,
  `prs compile --check`, `prs diff --check`, and `prs fmt --check` for deterministic machine-readable
  changes and formatting checks without generated-file writes. The JSON of `prs diff`, `prs release`,
  `prs approve`, `prs audit log`, `prs eval run`, `prs eval compare` and `prs validate` is
  versioned and stable, see
  [JSON Output](https://getpromptscript.dev/reference/json-output/).

## Adopt Without a Rewrite

```bash
prs import CLAUDE.md
prs migrate --static --dry-run
prs migrate --static
prs migrate --llm
```

Import existing Claude Code, GitHub Copilot, Cursor, AGENTS.md, and other instruction files. Review
the generated `.prs` source, preview output with `prs compile --dry-run`, then migrate targets at
your own pace. Migration preserves existing PromptScript configuration and source instructions;
when it finds neither instruction files nor a Ruler or rulesync project, it changes nothing.

Targets with native skill support can also receive the bundled PromptScript language skill. This
lets compatible agents read and maintain `.prs` files from plain-language requests. Disable it
with `includePromptScriptSkill: false`.

## Tooling

- [Online playground](https://getpromptscript.dev/playground/) - edit source and inspect generated
  output in the browser
- [VS Code extension](https://marketplace.visualstudio.com/items?itemName=promptscript.promptscript-language) -
  help while you write, see [Editor Support](#editor-support)
- [Docker image](https://github.com/mrwogu/promptscript/pkgs/container/promptscript) - portable CLI
  for local use and CI
- `prs serve` - connect the online playground to local files
- `prs compile --watch` - recompile after editor changes
- `prs hooks install` - integrate supported AI tools and protect generated files

### Editor Support

The [PromptScript extension](https://marketplace.visualstudio.com/items?itemName=promptscript.promptscript-language)
for VS Code shows errors while you type, suggests blocks, fields, and values, formats like `prs fmt`,
and lists the outline of a file. Go to definition opens a local import, and hover explains a block or
a field. In a workspace which you trust it also reports an import whose file does not exist, and tells
which file sets a value. The extension starts no program of your project and does not use the network. On vscode.dev
you get the highlighting only. See the [VS Code guide](https://getpromptscript.dev/guides/vscode/).

## Documentation

| Resource                                                                      | Description                                                 |
| :---------------------------------------------------------------------------- | :---------------------------------------------------------- |
| [Getting Started](https://getpromptscript.dev/getting-started/)               | First project from initialization to native output          |
| [What Is New in 2.1](https://getpromptscript.dev/guides/whats-new-2-1/)       | New features with short examples, and how to update         |
| [VS Code Extension](https://getpromptscript.dev/guides/vscode/)               | Errors, suggestions, format, outline, and navigation        |
| [Agent Platform](https://getpromptscript.dev/features/)                       | Skills, agents, MCP, plugins, hooks, workflows, and targets |
| [Language Reference](https://getpromptscript.dev/reference/language/)         | Complete PromptScript syntax                                |
| [CLI Reference](https://getpromptscript.dev/reference/cli/)                   | Commands and options                                        |
| [JSON Output](https://getpromptscript.dev/reference/json-output/)             | Stable JSON of prs commands, stdout rules, exit codes       |
| [Configuration Reference](https://getpromptscript.dev/reference/config/)      | Targets, registries, builds, policies, and formatting       |
| [Security Guide](https://getpromptscript.dev/guides/security/)                | Validation rules, injection detection, and safe registries  |
| [Evaluating Prompts](https://getpromptscript.dev/guides/evals/)               | Eval suites, the LLM judge, the replay cache, and reports   |
| [Model Catalog](https://getpromptscript.dev/reference/models/)                | Model aliases and per-target model names                    |
| [Anonymous Usage Telemetry](https://getpromptscript.dev/reference/telemetry/) | Collected fields, delivery, and opt-out controls            |
| [Glossary](https://getpromptscript.dev/glossary/)                             | Every PromptScript term in one place                        |
| [FAQ](https://getpromptscript.dev/guides/faq/)                                | Common questions about adoption, targets, and security      |
| [Enterprise Guide](https://getpromptscript.dev/guides/enterprise/)            | Organization-wide adoption and governance                   |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and
[open issues](https://github.com/mrwogu/promptscript/issues).

PromptScript is available under the [MIT License](LICENSE).
