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

# First import your own text from the files which Ruler wrote, see below
# Look at the warnings too, and move what you still need out of .ruler/
prs validate --strict

# Then remove the files of Ruler and write the new ones
ruler revert
prs compile
```

`prs migrate --static` ends with these steps as a numbered list, and leaves out those which your project does
not need. With `--dry-run`, `--files` or `--llm` the list of these steps is not there.

Look for [own text in the files which Ruler wrote](#own-text-in-a-file-of-ruler) before `ruler revert`,
because it removes them or puts an older copy back. Commit your work too. Git has no copy of a file which
it ignores or does not track, and the block of Ruler in `.gitignore` can hide these files. Copy them to a
folder outside of the project first.

Without `ruler revert` the old output is still there, and `prs compile` does not replace files which
it did not write unless you agree or pass `--force`. Copied skills and subagents can stay after a
revert, above all in nested folders. Compare them with `git status`, then use
`prs compile --force`.

`prs migrate` names at its end the old rule files of Ruler which are still in the folder of a tool, for
example in `.cursor/rules/`. It compares them with your rules. The text of a file with the same text is
there twice until you delete it. For one with another text the command says so. Look at it, and import your
own text before you delete it.

`--force` also replaces the `SKILL.md` of an installed skill in `.agents/skills/` with the name of one of
yours. A warning names them, so rename one of the two when you need both.

An agent or a skill can have a text such as "read `.ruler/...`", and this does not work any more without the
folder. A warning names the new files with such a text. Look at them first, and delete `.ruler/` after that.

## What Is Taken

| Ruler                                            | PromptScript                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------------- |
| Rules in `.ruler/**/*.md`                        | `.prs` files in `.promptscript/migrated/`                              |
| `AGENTS.md` in the project root                  | The same, before the other rules. A file which Ruler wrote is left out |
| `.ruler/skills/**/SKILL.md` and files beside it  | `.promptscript/skills/<name>/`, groups are flattened                   |
| `.ruler/agents/**/*.md`, when they are turned on | `.promptscript/agents/<name>.md`                                       |
| `[mcp_servers]`, `.ruler/mcp.json`               | [`@mcpServers`](../reference/language.md#mcpservers)                   |
| `default_agents`, `[agents.<name>] enabled`      | `targets` in `promptscript.yaml`                                       |
| `[agents.<name>] output_path`                    | `output` of the target                                                 |

Ruler starts each file which it writes with a comment such as `<!-- Source: .ruler/a.md -->`. Such a
file is not imported, also not from an `output_path` inside of `.ruler/`, and a warning names it. Files in
`.ruler/` which the command does not read are named too.

### Own Text in a File of Ruler

When you have added own text to a file which Ruler wrote, run `prs import` for it after the migration.
Import it before you compile, because `ruler revert` or `prs compile --force` replaces the file:

```bash
prs import CLAUDE.md --output .promptscript/claude-md
```

Then add `@use ./claude-md/imported` to `.promptscript/project.prs`. When `promptscript.yaml` has another entry
file, in `input.entry` or in the `entry` of a build, add it there, with a path relative to that file. For
an entry file in the project root it is `@use ./.promptscript/claude-md/imported`. With more than one entry file add
it to each one which needs the text.

For a second file use another folder, and add a second line:

```bash
prs import AGENTS.md --output .promptscript/agents-md
```

```promptscript
@use ./claude-md/imported
@use ./agents-md/imported
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODsKAHpGKAw3KQBaEnEKiDJmag5vX1Lyio1OU0bm1rR2zpB8unRsPEQmGrqYIZa2jukqWhAGFnYBnl4AZTc0cghpWXlbXiJScjtqD2UcGGoYCl4AOWYsewwOwzACmevHEzEYbi0IiwEDYdDEnl4rG+Yl4rwwUF+jAA1v0KMUhCJeIErCEUvNag0mitRmtvCA4nAEiJkuEQOksrl6SSSBBCBBWGEsA8YD5Cr44CJPH9xMpicEWFIwsgIgAFGqMGA4ZhQKTUWSS8TSiIAXTiHAl-PUStV6s12t1+owUuodNNBWKrwl1AgjGhbFlcXqrLVGA1Wp1L1R8CFPr9rDy+QmUxAmFw+H67DgyxGY3WNHoTDYHC4cz4RxOUDOMjkQLsN2i90evGer3eXx+mH+zEBV1B4Mh2BhrDhTpkSJ+ojRGMw2Nx+P8RLiEFCrIzgypOdpeWCjMSLLSmRy294PL5AoUwtFxQlo+lAZJCpg1pAIbD9sjN+drrN0ctz9fdoRnqn6Gi6JpXr4noxr6Q73sEQY2qGgEOlB3owWwCYTMaDADNQjj4PWdwbAWABuLxwEO+CpBMQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The rules of Ruler in this file are there twice then, so remove them from the imported `.prs` file.

### In a Project with a Config

A `promptscript.yaml` stays as it is, and your entry file gets an `@use` for the rules and one for the
servers, which are in `.promptscript/migrated/mcp-servers.prs`. Warnings name
the targets which only Ruler had, and the targets which need `version: full`.

- A server with a name which your project already has is left out. A compile would join the two, and
  then the new address gets the old credentials.
- When your project has a block in a shape which takes no other text, for example `@context` with
  fields only, the text for it goes to another block, and a warning names both. An imported rule for
  some files with the name of an own `@guards` entry gets a new name.
- After the migration the command reads the project again. A warning names each line of the rules which
  is not in it, for example because your own text already has the same words and more. With
  `--dry-run` there is no such check.
- When the project does not resolve, the servers are left out, and a warning says that the rules were
  not checked.
- `@mcpServers` needs syntax 1.4.0. An older entry file is raised to it.
- With `--backup` the files which are replaced are first copied to `.prs-backup/`, byte for byte.

`--files` imports only the rule files you name, without skills, agents, servers and targets. Servers of
an earlier migration stay. `--llm` covers the rule files only. With both flags the targets are those of
`ruler.toml` only when the project has neither a config nor a file of a known tool.

### A Second Run

The command writes a file which does not exist yet, and leaves one alone which already has the same text.
For every other file which it would change, it stops before it writes anything and names all of them. Use
`--force` to replace them, or `--backup` to keep a copy. Only an `@use` line and a newer syntax version
are added to your entry file without a question. The command deletes no file, and a file which it
replaces keeps its own `@use` lines. A warning names an `@use` inside a block which is not in the new text.

A last warning names the files in `.promptscript/migrated/` which this run did not write, for example
because their rule is gone. They stay as they are. Delete them and their `@use` line when you do not
need them. With `--files` there is no such warning.

When there is nothing new, for example after you have deleted `.ruler/`, the command says so and names
the files of the earlier migration. Keep those which your project uses, because they have your rules now.

When a rule file is gone, or with `--files`, a kept `@use` line can move to the end of its file, so the
next run can ask for `--force` once although no text has changed.

## What Changes

When `ruler.toml` or `.ruler/mcp.json` cannot be read, or is a symbolic link, the command stops
and writes nothing. With `--files` and `--llm` it does not read `.ruler/mcp.json`. Every change and everything that is left out
is printed as a warning. These are the common ones:

- **Secrets of MCP servers.** A literal secret which is a whole value of `env` or `headers`, also after
  `Bearer`, is replaced by a new variable with the names of the server and the key, for example
  `${DOCS_API_KEY}`. The warning says which variable to set. A server which has, or can have, a literal
  secret in its command, its arguments or its `url` is left out as a whole, and the warning names its
  file. Read the secret from a variable there and run the command again, or write the server into
  `@mcpServers` yourself. For a name such as `--token`, `password=` or `licenseKey` every literal value
  counts as a secret, also `true` or a number. Without such a name the command looks for the usual
  forms of keys and for long random words. No such check is complete, so look over the new files before
  you commit them, above all `@mcpServers`. A new variable never has a name which a file of your project already reads.
- **Hooks and servers in a skill.** The file is copied as it is. When a hook or a server in
  its frontmatter can have a literal secret, a warning names the file and the hook. Read the secret from
  a variable there before you compile or commit. The rest of the text is not checked.
- **No `default_agents`.** Ruler then writes files for every agent it knows. The targets are the default
  ones of your user config, else the tools whose files are in the project, so check the list in
  `promptscript.yaml`. With none of both the command stops, and you name the targets with `--targets`.
- **Agents without a target.** PromptScript has no target for Firebase Studio, Firebender and
  JetBrains AI Assistant. `agentsmd` is for every tool which reads `AGENTS.md`. A warning says when none
  of your targets writes this file, then add one which does, for example `codex`.
- **Skills which are turned off.** With `[skills] enabled = false` they are not copied, and the
  warning names them.
- **Disabled agents.** An agent with `[agents.<name>] enabled = false`, or one which `default_agents`
  does not name, never becomes a target because of files in the project or because of the defaults in
  `~/.promptscript/config.yaml`. When no agent is left the command stops, and you name the targets with
  `--targets`. This is the same with `--files` and `--llm`.
- **Targets which Ruler did not write for.** When you name such a target with `--targets`, or your
  `promptscript.yaml` has it, it gets the rules, but no skills, subagents or MCP servers of Ruler. A new
  config has `includeSkills: false` and `includeAgents: false` for it. Servers have one switch for all
  targets, so they get `enabled: false`. Change these lines when the target may have them.
- **Fields of a subagent.** Only the fields which Ruler writes are taken: `name`, `description`,
  `tools`, `model`, `readonly`, `is_background` and `targets`, and also `disallowedTools`, which only
  takes tools away. In `targets` these are `model` and `permission` of `opencode`. A warning names the
  others, for example `permissionMode`, `hooks` or `mcpServers`.
- **Unknown agents.** A warning names the agents in `ruler.toml` which PromptScript does not know.
- **Output paths.** A path outside of the project or with `${` in it is left out, and a warning names it.
- **Subagents.** Ruler writes them only with `enabled = true` in `[agents]`. Without it they are not
  copied, and the warning names them.
- **MCP servers which are turned off** get `enabled: false`. PromptScript has one switch for all
  targets, so a server which Ruler turns off for one agent is off everywhere. Remove the line
  when every target may use it.
- **MCP servers for a target without them.** PromptScript writes no MCP file for some targets, for
  example OpenCode. A warning names them.
- **Cursor.** It gets `version: full` when there are skills, subagents or servers, because the other
  versions do not write them.
- **Files of a skill.** `.git` folders are not copied, and no files which usually hold a secret: `.env`,
  `.envrc`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json` and key files such as
  `id_rsa` or `*.pem`. A secret in another file is copied with it. Files over 100 MB are not copied. Binary files and files over 1 MB are
  copied, but `prs compile` does not write them, and the warning names them.
- **Names which differ only in case.** Two skills such as `Review` and `review` are one folder on many
  disks. Only the first is copied, and a warning names the other. This is the same for subagents.
- **Large files.** The command stops and names a rule or config file of Ruler which is over 1 MB.
- **Symbolic links.** They are not followed, also not `.ruler`, `.gitignore` or the
  `.skillignore` of a skill.
- **Limits of a subagent.** An agent with a tool limit is left out for targets which cannot write it,
  for example Cursor and Codex. Some targets have no place for `tools`, `disallowedTools`, `readonly` or
  the OpenCode permissions, and only GitHub Copilot keeps an empty `tools` list. The subagent would get
  more there than before, so a new config has it in `excludeAgents` of these targets. With an existing
  config the subagent is left out until you add that line. Claude Code never got `readonly` from
  Ruler, so there the subagent stays, and `tools` limits it.
- **`timeout` of an MCP server.** Set `timeoutMs`, which is in milliseconds.
- **`[gitignore]`, `[backup]` and merge strategies.** They have no equal in PromptScript.

## The Block in .gitignore

Ruler adds the files it writes to a block in `.gitignore`. PromptScript writes many of the same
paths, so Git would not show them. Remove the block between `# START Ruler Generated Files` and
`# END Ruler Generated Files`, unless you want the files ignored.

## Skills Which Are Already in .agents/skills

PromptScript also reads the skills in `.agents/skills`, for example those which `npx skills` has
installed. This has nothing to do with Ruler:

- `prs compile` stops with `PS2000` when the frontmatter of such a skill is not valid YAML. A list in
  `metadata` only gives a warning.
- When `.claude/skills/<name>` is a link to `.agents/skills/<name>`, the link stays, see
  [Skills Installed by Another Tool](local-skills.md#skills-installed-by-another-tool). Another link in
  an output path stops the compile with `PS1003`.

When the other tool should go on managing these skills, add `universalDir: false` to
`promptscript.yaml`. PromptScript then does not read them. It still writes to this folder for targets
such as Codex, so a skill of yours with the same name can replace the installed one with
`prs compile --force`. Rename one of the two before you compile, or leave the skill out of the target
with [`includeSkills`](../reference/config.md#targets), a list of the skills which it gets.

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
