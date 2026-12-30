---
title: Migrate from Ruler
description: Turn a .ruler folder with its rules, skills, subagents, MCP servers and ruler.toml into a PromptScript project with prs migrate.
---

# Migrate from Ruler

`prs migrate` reads a [Ruler](https://github.com/intellectronica/ruler) project from its `.ruler/`
folder. It never changes or deletes a file of Ruler.

```bash
# See what would be written
prs migrate --static --dry-run

prs migrate --static
prs validate --strict

# Remove the files which Ruler wrote, then write the new ones
ruler revert
prs compile
```

Without `ruler revert` the old output is still there, and `prs compile` does not replace files which
it did not write unless you agree or pass `--force`. Copied skills and subagents can stay after a
revert, above all in nested folders. Compare them with `git status`, then use
`prs compile --force`.

## What Is Taken

| Ruler                                           | PromptScript                                                           |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| Rules in `.ruler/**/*.md`                       | `.prs` files in `.promptscript/`                                       |
| `AGENTS.md` in the project root                 | The same, before the other rules. A file which Ruler wrote is not read |
| `.ruler/skills/**/SKILL.md` and files beside it | `.promptscript/skills/<name>/`, groups are flattened                   |
| `.ruler/agents/**/*.md`                         | `.promptscript/agents/<name>.md`                                       |
| `[mcp_servers]`, `.ruler/mcp.json`              | [`@mcpServers`](../reference/language.md#mcpservers)                   |
| `default_agents`, `[agents.<name>] enabled`     | `targets` in `promptscript.yaml`                                       |
| `[agents.<name>] output_path`                   | `output` of the target                                                 |

In a project which already has a `promptscript.yaml` the config stays as it is. Rules and servers go
to `.promptscript/migrated/`, and a warning names the targets which only Ruler had.

`--files` imports only the rule files you name, without skills, agents, servers and targets. `--llm`
covers the rule files only.

## What Changes

Every change and everything that is left out is printed as a warning. These are the common ones:

- **Secrets of MCP servers.** A literal secret in `env`, `headers`, `args` or `url` is not copied. The
  `.prs` file gets a reference such as `${API_KEY}`, and the warning names the variable to set. The
  command knows a secret by its name, for example `--token` or `password=`, and by the usual forms of
  keys. Look over `@mcpServers` before you commit it, because these stay as they are: short options
  such as `-p <password>` and `-u admin:<password>`, a value which starts with a dash, and a key in
  the path of a URL. The webhook addresses of Slack, Discord, Teams and Telegram are known.
- **No `default_agents`.** Ruler then writes files for every agent it knows. The targets are the
  tools whose files are in the project, so check the list in `promptscript.yaml`. With no such files
  the command stops, and you name the targets with `--targets`.
- **Agents without a target.** PromptScript has no target for AgentsMd, Firebase Studio, Firebender
  and JetBrains AI Assistant. For a plain `AGENTS.md` choose a target which writes one, for example
  `codex`.
- **Skills which are turned off.** With `[skills] enabled = false` they are not copied, and the
  warning names them.
- **Subagents which are not turned on.** They are copied, delete the ones you do not want. MCP
  servers which are turned off get `enabled: false`.
- **Files of a skill.** `.git` folders are not copied, and no files which usually hold a secret: `.env`,
  `.envrc`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json` and key files such as
  `id_rsa` or `*.pem`. A secret in another file is copied with it. Binary files and files over 1 MB are
  copied, but `prs compile` does not write them, and the warning names them.
- **Symbolic links.** They are not followed, also not `.ruler` or `ruler.toml` itself.
- **`readonly` and OpenCode permissions of a subagent.** Use `tools` or `disallowedTools`.
- **`timeout` of an MCP server.** Set `timeoutMs`, which is in milliseconds.
- **`[gitignore]`, `[backup]` and merge strategies.** They have no equal in PromptScript.

## The Block in .gitignore

Ruler adds the files it writes to a block in `.gitignore`. PromptScript writes many of the same
paths, so Git would not show them. Remove the block between `# START Ruler Generated Files` and
`# END Ruler Generated Files`, unless you want the files ignored.

## Nested .ruler Folders

A `.ruler/` folder below the root, as `ruler apply --nested` uses it, is a project of its own. The
command names these folders, and you run it in each of them:

```bash
cd packages/api
prs migrate --static --targets claude codex
prs compile
```

The folder gets its own `promptscript.yaml`. Its rules, skills and servers stay apart from those of
the root, as they were before.

The global configuration of Ruler in `~/.config/ruler` is not read.
