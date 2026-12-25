---
title: Upgrade 1.29 to 2.0
description: Breaking changes in PromptScript 2.0 which can stop a project which worked with 1.29, how to see if you are affected, and how to fix it.
---

# Upgrade 1.29 to 2.0

2.0 has a few breaking changes. They are all fixes, so most projects need no change in their files.

A version range such as `^1.29.0` and the Docker tag `1` stay on 1.x. They do not get 2.0 or later
fixes until you update them.

| Change                                                                                        | You are affected when                                                                                  |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                     | a registry URL starts with `http://` and the registry needs a token                                    |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                     | your project has its own `@skills` block and imports a registry skill with `references`                |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory) | you keep skills, commands or agents in `.agents` or in your `universalDir`                             |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)         | an `@extend` writes fields into a value which can only be text, such as `content` of a skill           |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                             | your project has a skill or a `SKILL.md` with the name of an inherited or imported skill with `sealed` |
| [MCP server configs are checked more strictly](#mcp-server-configs-are-checked-more-strictly) | an agent has its own MCP config, or a server has `args` or `timeoutMs`                                 |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)             | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                        |

## Check Your Project

Update the CLI on a branch:

```bash
npm install -g @promptscript/cli@2
prs --version
```

When the CLI is a dependency of the project, change the version there. Then run:

```bash
prs validate --strict
prs compile --dry-run
prs diff --all
```

If all three pass and the diff has only changes you expect, there is nothing more to do.

## Registry Tokens Go Only Over https

No registry token is sent over `http://` any more. This is for a Git registry (`registry.git`,
`registries`) and for an HTTP registry (`registry.url` with `registry.auth`). A registry on
`http://` which needs the token fails now. This is so also when the server redirects to `https://`.

Write the `https://` URL in `promptscript.yaml`. A registry which needs no token still works over
`http://`.

See [Token Authentication](registry.md#token-authentication-github_token).

## Some Lockfiles Need `prs lock` Once

Earlier versions could miss the hash of a registry skill reference in a project with its own
`@skills` block, also when it has a skill with the name of a registry skill. Nothing was printed
about it. Now `prs compile` and `prs validate --strict` stop with `has no integrity hash in lockfile`.

Run this once and commit the lockfile:

```bash
prs lock
git add promptscript.lock
```

## `prs validate` Checks the Universal Directory

`prs validate` and `prs check` now read the same files as `prs compile`, with the skills, commands
and agents of the [universal directory](../reference/config.md#universaldir). So they can report
findings which you did not see before. For example an `http://` link in `.agents/skills/x/SKILL.md`
gives `PS010`, and this fails `prs validate --strict`.

Fix the reported file. When the finding is about the syntax version, `prs validate --fix` can repair
it. `universalDir: false` keeps the directory out, but then its skills are not compiled either.

## Fields in a Text-Only Value Are an Error

Some values can only be text, for example `description` or `content` of a skill. When an `@extend`
wrote fields into such a value, the fields or the text were lost without a message. Now it is an
error:

```text
The content of "review" in @skills can only be text, so it cannot have fields. Write the fields to "review" itself.
```

Write the fields one level higher, as the message says. A skill which is only a text must be written
as an object, with the text as its `content`.

Fields written into other `"""` texts were lost too. Now they are in the output, so look at the diff
of the generated files.

See [Extending a Text Value](../reference/language.md#extending-a-text-value) for the full list.

## Codex MCP Servers Move to `.codex/config.toml`

The `codex` target writes the servers of `@mcpServers` as `[mcp_servers.<name>]` tables in
`.codex/config.toml`. Before, it wrote `.codex/mcp.json`, which Codex does not read.

- **Codex now starts these servers** in a trusted project. Check the list before you compile.
- `prs compile` removes `.codex/mcp.json` while it holds what your current `@mcpServers` gives.
  A file with other content stays. Delete it yourself if PromptScript wrote it.
- A `.codex/config.toml` which you wrote or edited is not overwritten, so `prs compile` stops.
  This holds also for settings added below the generated header. Move your settings to
  `~/.codex/config.toml` and delete the project file.
- An `sse` server is left out, because Codex cannot connect to it.

## MCP Server Configs Are Checked More Strictly

PS035 now also checks the MCP server configs of agents, including
`targets.<target>.mcpServers`. These are new errors:

- `timeoutMs` of 0 or below, also in `@mcpServers`.
- `args` which is not a list, also in `@mcpServers`.
- A plain secret in `env`, such as `API_TOKEN: "abc"`. Use `{ fromEnv: "API_TOKEN" }`.
- `tools`, `enabledTools` or `disabledTools` as a string, and `disabled` as a string.
- An inline `command` which is an empty list or has items which are not strings.
- An `env` value which is an object without `fromEnv`.
- `headers` which are not an object, or a header which is not a string.
- `timeoutMs` as a string, and a `transport` which is not a string.
- An inline transport other than `stdio`, `local`, `http`, `streamable-http` or
  `sse`, such as `type: "ws"` or `type: "remote"`.
- An inline `url` which does not start with `http://` or `https://`, such as
  `url: "${MCP_URL}"`.

The output changes too. Claude agents can now get `disallowedTools` and a
shorter `tools` list from their MCP limits, so an agent can lose tools it had.

`enabled_tools` and `disabled_tools` now count like `enabledTools` and
`disabledTools`, so an output can have fewer tools than before.

A GitHub agent no longer gets a server whose `disabledTools` cannot be taken
from a list of names, for example without `enabledTools`. A warning says so.

PS035 warns when the allow lists of one server (`enabledTools`,
`enabled_tools`, `tools`) have no tool in common, because no tool is then
allowed. A tool list which is no list, such as `tools: "read"` or
`disabledTools: "read"`, is an error and allows no tool. The per-tool `tools` table of Codex stays valid.

`enabled: false` now counts like `disabled: true`. The per-tool `tools` table
takes only `approval_mode` and `output_token_limit`, and only the own config of
a Codex agent writes it.

A Claude agent which names a top-level server now keeps its `disabled`,
`enabledTools` and `disabledTools`. With `enabledTools` the agent needs a
`tools` list which names the server, or it gets no tool of it.

An inline server is now written into the agent file, together with the value of
an inline header such as `Authorization`. Check that no secret is in it.

Check the `tools` list of MCP servers. An MCP server without tools is now
written as disabled, or left out of the MCP file, and some targets get their own
key names for the tool lists. See [MCP files](../reference/config.md).

These targets write their MCP servers where the tool reads them:

| Target      | Before                                 | Now                                         |
| ----------- | -------------------------------------- | ------------------------------------------- |
| `roo`       | `.roo/mcp_settings.json`               | `.roo/mcp.json`                             |
| `windsurf`  | `.windsurf/mcp_config.json`            | `.devin/mcp_config.json`                    |
| `continue`  | `.continue/config.json`                | `.continue/mcpServers/mcp.json`             |
| `gemini`    | `.gemini/mcp_config.json`              | `.gemini/settings.json`                     |
| `qwen-code` | `.qwen/mcp.json`                       | `.qwen/settings.json`                       |
| `crush`     | `.crush/mcp.json`                      | `crush.json`                                |
| `zed`       | `.zed/settings.json`, key `mcpServers` | `.zed/settings.json`, key `context_servers` |
| `kilo`      | `.kilocode/mcp_settings.json`          | `.kilo/kilo.json`                           |

The Devin Local agent of Devin Desktop reads `.devin/mcp_config.json`. Cascade
reads only the file in your home folder. For `roo`, `windsurf` and `continue`,
`prs compile` stops when a file at a new path exists and it did not write it.
Move your servers into `@mcpServers`, or drop the target.

For the other five, the file holds settings of your own, so `prs compile` merges
the servers into it. See [MCP files](../reference/config.md).

The next compile removes the old file while it holds what `prs` wrote. With
`output.manifest: true` it also removes an old file which `prs` wrote from other
servers. Delete a file which you changed yourself.

`cline`, `goose` and `openhands` document no project MCP file, so `prs` no
longer writes `.cline/cline_mcp_settings.json`, `.goose/mcp_config.json` or
`.openhands/mcp_config.toml`. Add your servers in the settings of the tool. The
next compile removes the old file while it holds what `prs` wrote. With
`output.manifest: true` it also removes an old file which `prs` wrote from other
servers. Delete a file which you changed yourself.

## A Seal Holds for a Local Skill

`sealed` now also applies when a local skill has the name of an inherited or imported skill.
`prs validate` and `prs compile` stop with `Cannot change sealed property 'content' on skill "s"` when
the local skill changes a sealed property. They stop with
`Cannot change protected property 'sealed' on skill "s"` when it removes a name from `sealed`.

Remove the property from the local skill, or give the local skill another name. The author of the
inherited skill can also remove the property from `sealed`.

With `sealed: true` a local skill also cannot add a property that can be sealed and that the inherited
skill does not have, such as `trigger`. A name in `sealed` which is a parameter needs a value before
another skill, an `@extend` or an `@override` changes such a property.

The same error stops an `@inherit` below a `@use` which changes a sealed property, and a `SKILL.md` of
your project which changes it or leaves it out. This is also for a skill with `content` and `sealed` in
your own `.prs` file. Before, the `SKILL.md` won there. Write the sealed value in the `SKILL.md`, remove
that file, or remove the property from `sealed`.

See [Sealed Properties](skill-overlays.md#sealed-properties).

## Import Paths Are Checked More Strictly

An `@` which starts a path segment is now part of the path, so `@company/@org/base` works. Because of
this a version cannot follow a `/` any more:

- `github.com/acme/r/@main` was the branch `main`. Now it is the folder `@main`. Write
  `github.com/acme/r@main` for the branch.
- A last segment which is a whole version, such as `/@1.2` or `/@^1`, is an error. Write the version
  without the `/` before it.

At syntax `1.6.0` and later the rules for `@use` did not run. Now they do, so `prs validate` and
`prs compile` can stop on a file which passed before:

- `PS006`: the path is wrong.
- `PS013`: `..` goes behind the start of the path, such as `./q/../a`.
- `PS020`: two `@use` have the same alias.
- `PS021`: the filter of the import is wrong, for example `only` together with `exclude`.

See [Registry](registry.md) for the forms of a path.
