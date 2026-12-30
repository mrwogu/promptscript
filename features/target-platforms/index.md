# Target Platforms

PromptScript includes 50 coding agent targets and two prompt targets. All coding agent targets
receive project instructions. Rich formatters additionally emit native skills, agents, commands, MCP
configuration, hooks, workflows, or plugin manifests when their platform supports those concepts.

## Platform Families

### Rich Native Formatters

Hand-written formatters model platform-specific capabilities:

- Claude Code
- GitHub Copilot
- Cursor
- Factory AI
- Codex
- Gemini CLI
- OpenCode
- Antigravity
- Grok Build

### AGENTS.md Targets

Targets using the shared AGENTS.md instruction contract:

- Aider
- Amazon Q
- Warp
- Zed
- Jules
- Devin
- Kimi CLI
- MiMo Code
- Deep Agents
- ForgeCode
- Amp
- Crush
- Kode
- Mistral Vibe
- Mux
- OpenHands
- Pi
- Neovate
- Pochi
- OpenClaw
- GitLab Duo
- Hermes Agent

### Markdown Instruction Targets

Targets using platform-specific instruction paths with shared rendering:

- Windsurf
- Cline
- Roo Code
- Continue
- Augment
- Goose
- Kilo Code
- Trae
- Junie
- Kiro CLI
- Cortex Code
- Command Code
- MCPJam
- Qoder
- Qwen Code
- Zencoder
- AdaL
- iFlow CLI
- CodeBuddy

### Targets With the Same AGENTS.md

These 23 targets write the same `AGENTS.md`, so you can combine them without a conflict: the
AGENTS.md targets above without Hermes Agent, and Codex and OpenCode. An option which changes the
file of one target, such as `convention` or `agentsFrontmatter` of `codex`, makes it different, and
`PS4001` comes.

Factory AI, Grok Build, Hermes Agent, and Cursor and Antigravity with `version: agents-md` have a
layout of their own. When you combine one of them with another target, one file is used and `PS4001`
says which. See [the output plan](https://getpromptscript.dev/reference/cli/index.md#prs-compile).

GitHub Copilot with `version: full` writes a short `AGENTS.md` next to `.github/copilot-instructions.md`.
With another `AGENTS.md` target the file of that target is used, and `PS4001` says so. Copilot loses
nothing, because `.github/copilot-instructions.md` has the same text.

Some tools read more than one file. Neovate, Kode and OpenHands also read `CLAUDE.md`, so with the
`claude` target they get the same text twice.

## Configure Targets

Simple configuration:

```yaml
id: multi-target-project
syntax: '1.4.0'

targets:
  - github
  - claude
  - cursor
  - factory
  - codex
```

Feature-rich configuration:

```yaml
id: rich-target-project
syntax: '1.4.0'

targets:
  - github:
      version: full
  - claude:
      version: full
  - cursor:
      version: full
  - factory:
      version: full
      rulesMode: split
  - codex:
      version: full
      maxThreads: 6
      maxDepth: 2
  - gemini:
      version: full
```

## Output Modes

Most rich formatters expose three modes:

| Mode        | Typical output                                                                  |
| ----------- | ------------------------------------------------------------------------------- |
| `simple`    | Main instruction file                                                           |
| `multifile` | Main file plus rules, commands, prompts, or skills                              |
| `full`      | Richest target-native output, including agents and integrations where supported |

Additional modes:

- Cursor: `modern`, `multifile`, `legacy`, `agents-md`, `full`
- Antigravity: `simple`, `frontmatter`, `agents-md`
- Factory: `rulesMode: monolith|split`
- AGENTS.md targets: optional experimental frontmatter

## Capability Model

Target support is explicit and varies by native platform contract:

| Capability   | Typical target output                             |
| ------------ | ------------------------------------------------- |
| Instructions | Main Markdown or rules file                       |
| Scoped rules | Nested rule or instruction files                  |
| Skills       | Native `SKILL.md` directories or inlined guidance |
| Agents       | Native Markdown, TOML, or droid files             |
| Commands     | Prompt, command, or shortcut files                |
| MCP servers  | Native JSON or TOML configuration                 |
| Hooks        | Native settings or hook configuration             |
| Workflows    | Native workflow files                             |
| Plugins      | Native plugin manifests where implemented         |

Use the [formatter matrix](https://getpromptscript.dev/reference/formatters/index.md) for exact output paths and capability
support.

## Scoped Monorepo Output

Build profiles place target output under package or application directories:

```yaml
builds:
  backend:
    entry: .promptscript/backend.prs
    output: services/backend
    targets:
      - factory
      - codex:
          output: AGENTS.override.md
  frontend:
    entry: .promptscript/frontend.prs
    output: apps/frontend
    targets:
      - cursor:
          version: full
```

Compile one profile or all profiles:

```bash
prs compile --build backend
prs compile --all-builds
```

## Capability Portability

Portable PromptScript source does not force every platform into one schema. Instead:

1. Shared concepts remain platform-neutral.
2. Validators check field shape and target options.
3. Formatters emit native files for supported capabilities.
4. Unsupported target-specific behavior reports an actionable compatibility warning.
5. Main instruction output remains available across all targets.

Lifecycle hooks have an exhaustive 50-target capability registry. Native
project hooks are currently emitted for Claude, Codex, Cursor, Factory, Gemini,
GitHub, Grok, and Windsurf. Plugin-only, custom-agent-scoped, unsupported, and
incompatible output modes report `PS4002` rather than silently omitting enabled
hooks. See the [hook capability matrix](https://getpromptscript.dev/features/automation/index.md#hook-capability-matrix).

Review generated output and compatibility warnings when adopting a new target
or target version.

### Hermes Agent

Hermes Agent discovers project-local `AGENTS.md` files as workspace
instructions. See the official [context-files documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/context-files).

| PromptScript capability                  | Hermes output | Contract                                                                                                                                                           |
| ---------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Supported instruction blocks             | `AGENTS.md`   | `@identity`, `@context`, `@standards`, `@knowledge`, `@restrictions`, and `@examples` render into the single file                                                  |
| `simple`, `multifile`, `full`            | `AGENTS.md`   | All aliases intentionally emit the same file                                                                                                                       |
| Skills                                   | None          | No verified project-local Hermes skill output path; see the official [skills documentation](https://hermes-agent.nousresearch.com/docs/user-guide/features/skills) |
| Agents, commands, and workflows          | None          | No verified project-local native contract                                                                                                                          |
| Prompt definitions (`@prompts`)          | None          | Not instructions for a coding agent, so the block is skipped without a warning                                                                                     |
| Scoped rules (`@guards`) and local files | None          | No verified project-local native contract                                                                                                                          |
| Hooks, MCP servers, plugins              | None          | No verified project-local native contract; `PS4002` compatibility warnings include source locations                                                                |

PromptScript does not create `.hermes.md`, native skill directories, agent
files, command files, workflow files, prompt files, hook files, MCP
configuration, or plugin manifests.
Unsupported blocks other than `@prompts` are omitted with actionable non-fatal
compatibility warnings. Move required guidance into supported `AGENTS.md` instruction
blocks.

### GitLab Duo

GitLab Duo reads the root `AGENTS.md` file (GA in GitLab 18.8) and Agent Skills
from `skills/<name>/SKILL.md` at the repository root (GitLab 18.10+). The
GitLab UI surfaces the instructions from GitLab 18.11. See the official
[AGENTS.md documentation](https://docs.gitlab.com/user/duo_agent_platform/customize/agents_md/).

| PromptScript capability                  | GitLab Duo output | Contract                                                                                            |
| ---------------------------------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| Supported instruction blocks             | `AGENTS.md`       | Shared markdown rendering into the single root file                                                 |
| `simple` and `multifile`                 | `AGENTS.md`       | Single file; skills stay full-mode-only                                                             |
| `full`                                   | `AGENTS.md`       | Plus `skills/<name>/SKILL.md` for each skill                                                        |
| Agents, commands, workflows, and prompts | None              | No verified project-local native contract                                                           |
| Scoped rules (`@guards`) and local files | None              | No verified project-local native contract                                                           |
| Hooks, MCP servers, plugins              | None              | No verified project-local native contract; `PS4002` compatibility warnings include source locations |

## Prompt Targets

Two further targets are not coding agent targets. They compile the prompts of an application. See
[Application Prompts](https://getpromptscript.dev/guides/application-prompts/index.md).

| Target        | Output                                        | Content                                             |
| ------------- | --------------------------------------------- | --------------------------------------------------- |
| `bundle`      | `prompts/<key>.json` and `prompts/index.json` | One content-hashed JSON bundle per `@prompts` entry |
| `prompt-text` | `prompts/<key>.md` and `prompts/README.md`    | A Markdown preview of each composed system message  |

Prompt targets are opt-in. No default selection includes them: not `compile()`, not `compileAll`,
not the browser compiler, and not the `prs init` target picker. Name them in `targets` to use
them. They write nothing for a program without `@prompts` entries, and they need syntax `1.6.0`.
They have one version, `v1`, and no skills, agents, commands, hooks, or other resources.

## Related Documentation

- [Supported Formatters](https://getpromptscript.dev/reference/formatters/index.md)
- [Configuration: Targets](https://getpromptscript.dev/reference/config/index.md#targets)
- [Application Prompts](https://getpromptscript.dev/guides/application-prompts/index.md)
- [Agents](https://getpromptscript.dev/features/agents/index.md)
- [Skills and Resources](https://getpromptscript.dev/features/skills/index.md)
- [MCP Servers and Plugins](https://getpromptscript.dev/features/integrations/index.md)
- [Hooks and Workflows](https://getpromptscript.dev/features/automation/index.md)