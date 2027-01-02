<div align="center">

# @promptscript/cli

**Managing prompts can be easy. Build, compile and ship them like code.**

Share rules, skills, and agents across repositories. Check them before an agent reads them. Test,
approve, and release the prompts of your applications. All in Git, with native files for Claude Code,
GitHub Copilot, Cursor, and 47 more tools.

[![npm version](https://img.shields.io/npm/v/@promptscript/cli.svg)](https://www.npmjs.com/package/@promptscript/cli)
[![Node.js 22.22+](https://img.shields.io/badge/Node.js-22.22%2B-5FA04E?logo=nodedotjs&logoColor=white)](https://getpromptscript.dev/getting-started/#installation)
[![Deno 2.9+](https://img.shields.io/badge/Deno-2.9%2B-70FFAF?logo=deno&logoColor=000000)](https://getpromptscript.dev/reference/cli/#running-under-deno)
[![CI](https://github.com/mrwogu/promptscript/actions/workflows/ci.yml/badge.svg)](https://github.com/mrwogu/promptscript/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/mrwogu/promptscript/blob/main/LICENSE)

[**Get started**](https://getpromptscript.dev/getting-started/) ·
[**Documentation**](https://getpromptscript.dev/) ·
[**Playground**](https://getpromptscript.dev/playground/) ·
[**GitHub**](https://github.com/mrwogu/promptscript)

**Coming from Ruler or rulesync?** `prs migrate --static` moves the whole project:
[Ruler](https://getpromptscript.dev/guides/migrate-from-ruler/) ·
[rulesync](https://getpromptscript.dev/guides/migrate-from-rulesync/)

</div>

[![Watch the PromptScript introduction](https://getpromptscript.dev/assets/video/promptscript-promo-poster.jpg)](https://youtu.be/aZBhEFVImHQ)

## What is PromptScript?

PromptScript is an open-source compiler for AI coding agent rules. `.prs` sources
define instructions, project standards, restrictions, skills, agents, MCP servers, hooks, and
workflows, while `promptscript.yaml` configures targets and the policies for skill extensions and prompts.
PromptScript compiles them into the native files each AI tool already reads, including `CLAUDE.md`,
`.github/copilot-instructions.md`, `.cursor/rules`, and output for 47 more targets.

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

Every AI coding tool uses its own file names, formats, and paths. Teams using several tools end up
maintaining several copies of the same rules. Those copies drift, and a change made for one tool may
never reach the others.

PromptScript fixes the source instead of patching each generated file:

```text
.promptscript/project.prs
    -> resolve inheritance, imports, and policies
    -> validate language and capabilities
    -> compile deterministic native files
```

No runtime proxy and no hosted service. PromptScript runs on your machine and in CI, and each
selected platform keeps consuming its own native configuration.

## Why maintain native files by hand?

Even a few tools create copies that need the same manual updates. Errors stay hidden until an agent
reads the broken file. Policy changes become separate edits across every repository and tool.

With PromptScript, you change one source, review the generated diff, and validate it in CI. Git
records each change. Remote dependencies stay pinned in `promptscript.lock`, so builds remain
reproducible. Adding or switching tools does not require rewriting the source. See the
[full comparison](https://getpromptscript.dev/guides/vs-manual/).

## Install

Requires Node.js 22.22 or later.

```bash
npm install -g @promptscript/cli
```

Also available through pnpm or yarn:

```bash
pnpm add -g @promptscript/cli
yarn global add @promptscript/cli
```

Verify installation:

```bash
prs --version
```

## Running under Deno

The CLI also runs on Deno 2.9 or later. Install it globally from npm:

```bash
deno install -g --allow-env --allow-sys --allow-read --allow-write --allow-net --allow-run npm:@promptscript/cli
```

It can also run straight from the installed package or be compiled into a
standalone binary that needs no other runtime.

In any project that has `@promptscript/cli` in its dependencies, point Deno at
the installed bin shim:

```bash
deno run --allow-env --allow-sys --allow-read --allow-write --allow-net --allow-run node_modules/@promptscript/cli/bin/prs.js init
```

An `npm:@promptscript/cli` specifier resolves the published registry release
instead of the version installed in `node_modules`, so use the path above
whenever the project's own dependency is what should run.

Compile a self-contained `prs` binary, for example for CI images or machines
without Node:

```bash
deno compile --allow-env --allow-sys --allow-read --allow-write --allow-net --allow-run -o prs node_modules/@promptscript/cli/bin/prs.js
./prs --version
```

Add `--target x86_64-unknown-linux-gnu` (or `aarch64-unknown-linux-gnu`,
`x86_64-pc-windows-msvc`) to cross-compile for another platform.

What the permissions are for:

| Flag                            | Used for                                              |
| ------------------------------- | ----------------------------------------------------- |
| `--allow-env`, `--allow-sys`    | runtime detection, configuration, telemetry           |
| `--allow-read`, `--allow-write` | project files, caches, vendored dependencies          |
| `--allow-net`                   | registries, update checks, telemetry delivery         |
| `--allow-run`                   | git subprocesses, pagers, clipboard, guarded cleanups |

Guarded managed-output cleanup re-executes the CLI through a hidden worker
command: under `deno run` the worker is spawned with read and write access
scoped to the output directory, and a compiled binary re-executes itself.
Telemetry reports `runtime: deno` and is disabled with `DO_NOT_TRACK=1`.
Node.js 22.22+ remains fully supported with unchanged behavior.

## Quick Start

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

### What Compile Writes

Compile writes these files for the platform below, among others:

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

Coming from 2.0? See [what is new in 2.1](https://getpromptscript.dev/guides/whats-new-2-1/). Coming
from 1.x? 2.0 has breaking changes. Read the
[upgrade guide](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/) first.

## Define the Platform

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
    command: ["npm", "run", "typecheck"]
  }
}

@workflows {
  release: {
    description: "Prepare a validated release"
    content: "Run quality gates, summarize changes, and prepare release metadata."
  }
}
```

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

Run `prs compile`. Formatters map each supported capability to native target files and omit
unsupported platform-specific features.

## What PromptScript Manages

| Capability              | Source                                                            | Result                                                                           |
| :---------------------- | :---------------------------------------------------------------- | :------------------------------------------------------------------------------- |
| Instructions and policy | `@identity`, `@context`, `@standards`, `@restrictions`, `@guards` | Main instructions and scoped rules                                               |
| Portable skills         | `@skills`                                                         | Native skill directories with references, assets, scripts, and contracts         |
| Specialist agents       | `@agents`                                                         | Native Markdown, TOML, or droid files with models, tools, skills, and MCP access |
| User commands           | `@shortcuts`                                                      | Native prompts, commands, or documented shortcuts                                |
| Tool integrations       | `@mcpServers`                                                     | Platform-specific MCP configuration                                              |
| Capability bundles      | `@plugins`                                                        | Native plugin manifests where supported                                          |
| Automation              | `@hooks`, `@workflows`                                            | Lifecycle hooks and repeatable workflow files                                    |
| Prompt definitions      | `@prompts`                                                        | Typed inputs (syntax 1.6.0). `bundle` and `prompt-text` compile them             |
| Monorepo delivery       | `builds` in `promptscript.yaml`                                   | Scoped output for packages and applications                                      |

## Built-In Targets

PromptScript ships 50 coding agent targets and two prompt targets.

| Platform       | Primary and rich output                                                          |
| :------------- | :------------------------------------------------------------------------------- |
| GitHub Copilot | `.github/copilot-instructions.md`, agents, skills, prompts                       |
| Claude Code    | `CLAUDE.md`, `.claude/agents/`, `.claude/skills/<name>/SKILL.md`                 |
| Cursor         | `.cursor/rules/`, commands, with `version: full` also agents, MCP and hooks      |
| Factory AI     | `AGENTS.md`, `.factory/droids/`, skills, MCP, hooks and plugins                  |
| Codex          | `AGENTS.md`, `.codex/agents/*.toml`, skills and config                           |
| OpenCode       | `AGENTS.md`, agents, skills and commands                                         |
| Gemini CLI     | `GEMINI.md`, commands and interoperable skills                                   |
| Antigravity    | `.agent/rules/`, workflows and MCP configuration                                 |
| Grok Build     | `AGENTS.md`, `CLAUDE.md`, `.claude/` skills, agents and commands, `.grok/` hooks |

PromptScript also supports 22 AGENTS.md targets, including Aider, Amazon Q, Amp, Warp, Zed,
OpenHands, Kimi CLI, MiMo Code, Deep Agents, ForgeCode, and Hermes Agent, and 19 Markdown
instruction targets, including Windsurf, Cline, Roo Code, Continue, and Qwen Code.

See the [complete target and capability matrix](https://getpromptscript.dev/reference/formatters/).

### Prompts for applications

Two more targets are not coding agent targets. With syntax `1.6.0`, `bundle` compiles the
`@prompts` entries of a program to content-hashed JSON files under `prompts/`, and `prompt-text`
writes a Markdown preview of each composed system message. Both are opt-in: name them in `targets`.
They write nothing for a program without prompts. PromptScript does not escape, delimit or filter
the values an application puts into a prompt, and it does not enforce output schemas. Read the
[application prompts guide](https://getpromptscript.dev/guides/application-prompts/) before you
ship a bundle. Four runnable [application prompt examples](https://getpromptscript.dev/examples/application-prompts/)
show typed inputs, enum outputs, defaults and citations.

`prs release` stores bundles under their content hash in `.promptscript/releases/` and promotes them
through the environments you list in `releases.environments`, such as `staging` then `prod`. Every
promotion is a Git change you review, and
`prs release status --base refs/remotes/origin/main` checks the label changes of a pull request
with the rules of the base branch. See the
[releases guide](https://getpromptscript.dev/guides/releases/).

`prs eval run` runs a prompt over a dataset and checks every answer with assertions and, if you
want, an LLM judge. The default cache mode replays recorded answers, so a pull request check needs
no key and no network. `prs eval compare --fail-on-regression` fails when a later report is
worse than an earlier one. Without the flag it only prints the regression.
See the [evals guide](https://getpromptscript.dev/guides/evals/).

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

Applications read the released bundles with `@promptscript/runtime`, which checks the content
hash on every load. It is not published to npm yet. See
[Read a release in your application](https://getpromptscript.dev/guides/releases/#read-a-release-in-your-application).

## Skills from Local Files, Registries, or Git

```promptscript
@use ./skills/security-review.md
@use @company/skills/release@^2.0.0
@use github.com/acme/agent-skills/database-review@1.3.0
```

Skill directories can bundle `SKILL.md`, references, scripts, assets, and licenses while preserving
their directory structure:

```text
security-review/
├── SKILL.md
├── references/threat-model.md
├── scripts/scan.sh
└── assets/report-template.md
```

Manage remote skills from the CLI:

```bash
prs skills add github.com/acme/agent-skills/security-review@2.1.0
prs skills list
prs skills update
prs skills remove security-review
```

Remote imports are recorded in `promptscript.lock` with commit and SHA-256 integrity data.

## Composition and Governance

```promptscript
@inherit @company/platform
@use @team/backend

@override standards.testing {
  ["Use Vitest", "Require 95% coverage"]
}

@extend standards {
  testing: ["Run integration tests in CI"]
}
```

- Inherit organization, team, and project layers.
- Compose local files, Markdown skills, aliases, and direct Git imports.
- Extend selected paths with deterministic merges, negation, and sealed properties.
- Replace complete existing blocks or nested values with `@override`.
- Customize generated section titles with `@header`.
- Pass typed parameters to reusable templates.
- Enforce layer boundaries, protected properties, and registry allowlists with policies.
- Inspect skill provenance with `prs inspect <skill>`.
- Build reproducibly with version pins, lockfile integrity, and vendor mode.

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

It works for guards, skills, agents, shortcuts, commands, MCP servers, and hooks. Some tools read the
files of another tool, and then `prs compile` warns. See
[Entries for Some Targets](https://getpromptscript.dev/reference/language/#entries-for-some-targets).

### Configuration Layers

Settings merge in this order, highest first:

1. CLI flags and environment variables
2. Project `promptscript.yaml`
3. User config at `~/.promptscript/config.yaml`
4. System config, provisioned by IT: `/etc/promptscript/config.yaml` on macOS and Linux, `%ProgramData%\promptscript\config.yaml` on Windows

The user config wins over the system config. Between those two, `registries`, `defaults`, and `registry` merge one level deep, and a user `registry.url` without `git` drops the system git backend. Only `registry`, `registries`, and `telemetry` from the user and system layers reach a project's effective config. `defaults` (`team`, `targets`) are read by `prs init` only. `telemetry: false` at any layer is a hard opt-out: a higher-priority `telemetry: true` cannot turn it back on.

On Windows an admin should create the folder `%ProgramData%\promptscript` and give write access to admins only, also when it holds no config yet.

### Extending a Config File

Share settings across projects with `extends`:

```yaml
# shared/base.config.yaml
targets:
  - claude
registries:
  '@company': github.com/acme/promptscript-base
```

```yaml
# app/promptscript.yaml
id: app
extends: ../shared/base.config.yaml
targets:
  - github
```

The path is relative to the declaring file and chains are allowed, but a cycle is an error. Objects merge deeply and arrays are replaced, so `app` compiles only `github`. The exception is `policies`: base policies are kept and the extending file's policies are appended, and a policy that reuses a base policy name is an error. `governance.admins`, each owner list under `governance.roles` and `governance.codeowners.protect` are joined too, so an extending file can add entries but not remove them. A different `registry` backend in the extending file drops the base one.

See the [configuration reference](https://getpromptscript.dev/reference/config/) and the [enterprise guide](https://getpromptscript.dev/guides/enterprise/) for details.

## Monorepo Build Profiles

Create scoped builds in `promptscript.yaml`:

```yaml
builds:
  api:
    entry: .promptscript/packages/api.prs
    output: packages/api
    targets:
      - factory
  codex-api:
    entry: .promptscript/packages/api.prs
    output: packages/api
    targets:
      - codex:
          output: AGENTS.override.md
  web:
    entry: .promptscript/packages/web.prs
    output: packages/web
    targets:
      - cursor:
          version: full
```

```bash
prs build api
prs build codex-api
prs compile --build web
prs compile --all-builds
```

## Migrate Existing Instructions

```bash
prs import CLAUDE.md
prs import .github/copilot-instructions.md
prs migrate --static --dry-run
prs migrate --static
prs migrate --llm
```

Static migration deterministically imports detected instruction files. AI-assisted migration
generates a migration prompt and installs the PromptScript skill. Existing source instructions
remain untouched, and existing PromptScript configuration is preserved byte-for-byte. Static
output is isolated under `.promptscript/migrated/`; without
instruction files and without a Ruler or rulesync project nothing is written.
A line that only references another imported file, such as `@AGENTS.md` in `CLAUDE.md`, is left
out of the static output, so those rules appear once.

Projects from PromptScript 1.15 or older can preview syntax changes with `prs upgrade --dry-run`.

Preview before writing:

```bash
prs compile --dry-run
prs diff --all
prs diff --format json
prs diff --check # exit 1 if a generated file is out of date
```

`prs diff --format json` emits a versioned report with target, path, source provenance, ownership,
change kind, deterministic content hashes, warnings, and unsupported capability entries. Content is
omitted by default; add `--include-content` when automation needs canonical output text. Reports
with changes exit 0; compilation and report errors emit `success: false` and exit 1. With `--check`,
like `prs fmt --check` for sources, the command also exits 1 when a generated file is out of date.
See the
[diff schema](https://getpromptscript.dev/schema/diff/v1.json). The JSON output of `prs diff`,
`prs release`, `prs approve`, `prs audit log`, `prs eval run`, `prs eval compare` and `prs validate` is stable; the rules are on the
[JSON Output](https://getpromptscript.dev/reference/json-output/) page. Diff uses the complete configured
target when `--target` selects one, never writes generated files or registry cache metadata, and
requires Git registries to already exist in vendor mode or a valid local cache.

## Built-In Security Scanner

`prs validate` scans the instructions and skills in your entry file and everything it imports for
prompt injection, before anything is written. Encoded payloads are decoded first, so an attack
hidden in hex or Base64 does not get through:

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

`--strict` turns validation warnings into errors. Run `prs validate --strict` in CI so a poisoned
skill fails the build, not the agent. Warnings about imports and overlays are printed, but do not fail
it. See the
[security guide](https://getpromptscript.dev/guides/security/).

`prs validate --format json` prints one versioned report, see
[JSON Output](https://getpromptscript.dev/reference/json-output/).

## CLI Commands

| Command                                                 | Purpose                                                   |
| :------------------------------------------------------ | :-------------------------------------------------------- |
| `prs init`                                              | Detect project context and initialize PromptScript        |
| `prs compile`                                           | Compile all configured targets                            |
| `prs compile --check`                                   | Write nothing, exit 1 if a generated file is out of date  |
| `prs compile --watch`                                   | Recompile when source changes                             |
| `prs build <name>`                                      | Compile one named build profile                           |
| `prs compile --all-builds`                              | Compile every named profile                               |
| `prs validate --strict`                                 | Validate source, references and policies                  |
| `prs validate --fix`                                    | Upgrade outdated syntax declarations when possible        |
| `prs fmt [paths...]`                                    | Rewrite `.prs` files in canonical form (`--check` for CI) |
| `prs check`                                             | Check config, entries, lockfile, registry, and imports    |
| `prs diff --all`                                        | Preview compiled output differences                       |
| `prs inspect <skill>`                                   | Show skill layers and property provenance                 |
| `prs explain <path>`                                    | Show source and composition provenance                    |
| `prs hooks install [tool]`                              | Integrate supported AI tools and protect generated files  |
| `prs hook <action>`                                     | Low-level handler called by AI tool hooks                 |
| `prs skills <add\|remove\|list\|update>`                | Manage remote and local skills                            |
| `prs registry <init\|validate\|publish\|list\|add>`     | Manage registries and aliases                             |
| `prs pull`                                              | Pull updates from the registry                            |
| `prs release <build\|promote\|split\|rollback\|status>` | Release prompt bundles through environments               |
| `prs eval <run\|compare\|import>`                       | Run eval suites, compare reports, import samples          |
| `prs approve <id>@<hash>` / `prs approve --list`        | Record or list approvals of one prompt version            |
| `prs governance codeowners`                             | Write CODEOWNERS lines from the governance config         |
| `prs audit log`                                         | List approvals, promotions, experiments and changes       |
| `prs lock` / `prs update`                               | Pin or refresh remote dependencies                        |
| `prs vendor sync` / `prs vendor check`                  | Prepare and verify offline dependencies                   |
| `prs resolve <import>`                                  | Explain import resolution                                 |
| `prs import <file>` / `prs migrate`                     | Adopt existing instruction files                          |
| `prs upgrade`                                           | Upgrade `.prs` syntax versions                            |
| `prs update-check`                                      | Check npm for a newer CLI version                         |
| `prs telemetry <status\|enable\|disable>`               | Inspect or change anonymous telemetry settings            |
| `prs serve`                                             | Connect local files to the online playground              |

`prs explain` emits project-relative source paths by default. Pass
`--absolute-paths` to opt in to host filesystem paths. JSON output contains
`version`, `path`, `entries`, and `diagnostics`. The command exits nonzero for
missing paths, resolution failures, or fatal diagnostics; warning-only
diagnostics keep exit status 0.

`prs fmt` rewrites `.prs` files atomically and keeps comments and declaration order. A
blank line between entries is kept, several become one, and blank lines at the start or
end of a block, object, array or file are dropped. Arrays that do not fit in 100 characters
print one element per line. Comments and blank lines inside `@meta` stay in place, also
inside an array or object value and inside a parameter default. A comment inside the value of
an enum type there moves after the field. Blank lines inside `@use` and `@inherit` parameter
lists are dropped, and comments there move to their own line. Directory walks skip
`node_modules`, `vendor` and `.cache`. Files without the `.prs` extension and symbolic
links (to files or directories) are skipped, and read-only files are reported and not written. It exits 1 for a
missing path, a named path that is not a regular file, a directory or file that cannot
be read, a file that cannot be parsed or written, or (with `--check`) files that would
change. `--quiet` hides the `--check` file list.

See the [complete CLI reference](https://getpromptscript.dev/reference/cli/) for every option.

## Hooks and Generated-File Protection

PromptScript has two separate automation layers:

- `@hooks` compiles portable lifecycle events to native target hook configuration.
- `prs hooks install` integrates supported AI tools, recompiles after their `.prs` edit events, and
  redirects direct edits of generated files back to PromptScript source.

Use `prs compile --watch` for changes made in a general-purpose editor.

Targets with native skill support can receive the bundled PromptScript language skill, allowing
compatible agents to work with `.prs` source. Disable it with
`includePromptScriptSkill: false`.

## Privacy and Telemetry

PromptScript is a compiler, not a service. Compiling needs no hosted backend, and the output is
plain files in your repository. Anonymous usage telemetry never includes source, prompts, or file
paths. Turn it off with `prs telemetry disable` or `DO_NOT_TRACK=1`. See
[what is collected](https://getpromptscript.dev/reference/telemetry/).

## Docker

```bash
docker run --rm -v "$(pwd):/workspace" ghcr.io/mrwogu/promptscript:latest compile
```

## Editor Support

The [PromptScript extension](https://marketplace.visualstudio.com/items?itemName=promptscript.promptscript-language)
for VS Code shows errors while you type, suggests blocks, fields, and values, formats like `prs fmt`,
and lists the outline of a file. Go to definition opens a local import, and hover explains a block or
a field. In a workspace which you trust it also reports an import whose file does not exist, and tells
which file sets a value. The extension starts no program of your project and does not use the network. On vscode.dev
you get the highlighting only. See the [VS Code guide](https://getpromptscript.dev/guides/vscode/).

## Documentation

- [Getting Started](https://getpromptscript.dev/getting-started/)
- [What Is New in 2.1](https://getpromptscript.dev/guides/whats-new-2-1/)
- [VS Code Extension](https://getpromptscript.dev/guides/vscode/)
- [Agent Platform](https://getpromptscript.dev/features/)
- [Language Reference](https://getpromptscript.dev/reference/language/)
- [Configuration Reference](https://getpromptscript.dev/reference/config/)
- [JSON Output](https://getpromptscript.dev/reference/json-output/)
- [Target Matrix](https://getpromptscript.dev/reference/formatters/)
- [Security Guide](https://getpromptscript.dev/guides/security/)
- [Model Catalog](https://getpromptscript.dev/reference/models/)
- [Glossary](https://getpromptscript.dev/glossary/)
- [FAQ](https://getpromptscript.dev/guides/faq/)
- [Enterprise Guide](https://getpromptscript.dev/guides/enterprise/)
- [Playground](https://getpromptscript.dev/playground/)

## License

[MIT](https://github.com/mrwogu/promptscript/blob/main/LICENSE)
