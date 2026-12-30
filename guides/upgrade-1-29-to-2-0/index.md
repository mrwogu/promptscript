# Upgrade 1.29 or 1.30 to 2.0

2.0 has several breaking changes. Every project gets a new file to commit, the
[manifest](#compile-writes-a-manifest-of-its-files) of the generated files. Some projects stop until you
change them. The table shows which changes are for you.
[What Is New in 2.0](https://getpromptscript.dev/guides/whats-new-2-0/index.md) shows what you get.

This page is for 1.29 and 1.30. One change is in 1.30.0 already: links which lead out of a
[registry in Git](#statements-in-registry-files-take-effect).

A version range such as `^1.29.0` or `^1.30.0` and the Docker tag `1` stay on 1.x. They do not get
2.0 or later fixes until you update them.

| Change                                                                                                    | You are affected when                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Compile writes a manifest of its files](#compile-writes-a-manifest-of-its-files)                         | every project                                                                                                                                                                                                                                     |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                                 | a registry URL starts with `http://` and the registry needs a token                                                                                                                                                                               |
| [Registry variables go only to trusted hosts](#registry-variables-go-only-to-trusted-hosts)               | your project config uses `tokenEnvVar` or `${VAR}` for a registry on your own server                                                                                                                                                              |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                                 | your project has its own `@skills` block and imports a registry skill with `references`, or replaces the body of an imported skill with parameters, or the lockfile has one repository twice                                                      |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory)             | you keep skills, commands or agents in `.agents` or in your `universalDir`                                                                                                                                                                        |
| [Reference files of skills are scanned](#reference-files-of-skills-are-scanned)                           | a skill has files in `references/`, or other `.md`, `.mdx` or `.txt` files next to its `SKILL.md`                                                                                                                                                 |
| [Resolver errors have their own code](#resolver-errors-have-their-own-code)                               | a script looks for `PS2000` in the output of `prs`                                                                                                                                                                                                |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)                     | an `@extend` writes fields into a value which can only be text, such as `content` of a skill                                                                                                                                                      |
| [Codex MCP servers move to `.codex/config.toml`](#codex-mcp-servers-move-to-codexconfigtoml)              | you have the `codex` target and `@mcpServers`, or a `.codex/config.toml` which you wrote or edited                                                                                                                                                |
| [MCP server configs are checked more strictly](#mcp-server-configs-are-checked-more-strictly)             | an agent has its own MCP config, or a server has `args`, `env`, `timeoutMs` or a list of tools                                                                                                                                                    |
| [Output names of a prompt are checked](#output-names-of-a-prompt-are-checked)                             | a prompt in `@prompts` has a name in `output` with a dash, a space or a digit at the start                                                                                                                                                        |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                                         | your project has a skill or a `SKILL.md` with the name of an inherited or imported skill with `sealed`                                                                                                                                            |
| [`@inherit` does not replace an imported skill](#inherit-does-not-replace-an-imported-skill)              | an `@inherit` below a `@use` brings another `SKILL.md` skill with the same name                                                                                                                                                                   |
| [A local `SKILL.md` replaces the imported one](#a-local-skillmd-replaces-the-imported-one)                | a `SKILL.md` of your project has the name of a skill which you import or inherit                                                                                                                                                                  |
| [Skill parameters also fill the frontmatter](#skill-parameters-also-fill-the-frontmatter)                 | a skill file has `params`, or a `.prs` file writes the `description` of an imported skill                                                                                                                                                         |
| [An imported skill comes before the registry](#an-imported-skill-comes-before-the-registry)               | the registry has a skill with the name of one which you import or inherit                                                                                                                                                                         |
| [A removed reference leaves the output](#a-removed-reference-leaves-the-output)                           | an `@extend` or `@override` removes a path from `references`, or a skill with phases is very large                                                                                                                                                |
| [Fields of a `.prs` file win over `SKILL.md`](#fields-of-a-prs-file-win-over-skillmd)                     | a `SKILL.md` skill has fields in `.prs`, or `allowed-tools` for Factory, or `allowedTools` is one text                                                                                                                                            |
| [The `references` of a skill are copied](#the-references-of-a-skill-are-copied)                           | a skill in a `.prs` file, or a phase, has `references`                                                                                                                                                                                            |
| [Phases go only into the skills of their block](#phases-go-only-into-the-skills-of-their-block)           | an inline `@use` in `@skills` or `@extend skills` adds phases, or such a skill has a `SKILL.md`                                                                                                                                                   |
| [A `@skills` block with a text](#a-skills-block-with-a-text)                                              | a `@skills` block has a free text next to its skills, in a phase file or in a file which you import                                                                                                                                               |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)                         | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                                                                                                                                                                   |
| [`targetPattern` protects skills](#targetpattern-protects-skills)                                         | a `property-protection` policy has a `targetPattern`                                                                                                                                                                                              |
| [Policies know a registry file by its registry name](#policies-know-a-registry-file-by-its-registry-name) | you have a `layer-boundary`, `property-protection` or `registry-allowlist` policy                                                                                                                                                                 |
| [Statements in registry files take effect](#statements-in-registry-files-take-effect)                     | you import a `.prs` file with a repository URL or an alias from `registries`, and it has its own `@use`, `@inherit`, `@extend` or `@override`, or your `registry.git` holds a link out of the repository                                          |
| [Grok writes the Claude files by default](#grok-writes-the-claude-files-by-default)                       | you have the `grok` target without a `version`                                                                                                                                                                                                    |
| [Nine targets write `AGENTS.md`](#nine-targets-write-agentsmd)                                            | you compile for `opencode`, `openclaw`, `pi`, `mistral-vibe`, `openhands`, `mux`, `neovate`, `pochi` or `kode`                                                                                                                                    |
| [OpenClaw skills move to `.agents/skills`](#openclaw-skills-move-to-agentsskills)                         | you have the `openclaw` target and skills                                                                                                                                                                                                         |
| [Gemini skills are `SKILL.md`](#gemini-skills-are-skillmd)                                                | you have the `gemini` target and skills                                                                                                                                                                                                           |
| [Shared `AGENTS.md` with a fixed winner](#shared-agentsmd-with-a-fixed-winner)                            | two of your targets write `AGENTS.md` with different content                                                                                                                                                                                      |
| [More files carry a marker](#more-files-carry-a-marker)                                                   | you compile for `cline`, `codex`, `gemini`, `goose`, `roo`, `openhands` or the `legacy` version of `cursor`, or `output.markers` is `none`                                                                                                        |
| [Removed hooks leave settings files](#removed-hooks-leave-settings-files)                                 | the `claude` or `factory` target has `settings` and `@hooks`                                                                                                                                                                                      |
| [Variables in the config hold one value](#variables-in-the-config-hold-one-value)                         | `promptscript.yaml` has a `${VAR}` whose value is a list or a map                                                                                                                                                                                 |
| [Some values are checked more strictly](#some-values-are-checked-more-strictly)                           | a skill has `examples`, an agent has `tools`, `sandboxMode` or `reasoningEffort`, `@guards` have `requires`, a plugin has a `version`, `@meta` has `params`, or a target has `settings.permissions`                                               |
| [Registries and the server check addresses](#registries-and-the-server-check-addresses)                   | a registry has a `ref`, a token, a local path, or a user name in its URL, your project sets a registry URL which is not that of your user config, two `builds` need different versions of a repository URL, or you use `prs serve` behind a proxy |
| [Model aliases give newer models](#model-aliases-give-newer-models)                                       | an agent has `model: opus`, `sonnet` or `fable`, or names an older model                                                                                                                                                                          |
| [Links of project files stay in the repository](#links-of-project-files-stay-in-the-repository)           | a file, skill or folder of your project, its config or its lockfile is a symlink to a place outside its Git repository                                                                                                                            |
| [Registry files import only known repositories](#registry-files-import-only-known-repositories)           | a file of a registry or of another repository imports a repository which your project does not use                                                                                                                                                |

## Check Your Project

Each `PS` code of this page is explained in [Diagnostic codes](https://getpromptscript.dev/reference/diagnostics/index.md).

Update the CLI on a branch:

```bash
npm install -g @promptscript/cli@2
prs --version
```

When the CLI is a dependency of the project, change the version there. Then run:

```bash
prs validate --strict
prs compile --dry-run
prs diff --all --full
```

These commands read `input.entry` and the top-level `targets`. When your config has only `builds` and no
top-level `targets`, `prs compile` and `prs diff` stop with `No compilation targets`, so leave them out.
Check your `builds` with these commands, with the entry file and the name of each build:

```bash
prs validate --strict .promptscript/api.prs
prs compile --all-builds --dry-run
prs diff --build api --full
```

Look for `Would conflict` in the output of `prs compile --dry-run`. The dry run passes also with such
a line, but the real `prs compile` stops on these files when it cannot ask you, for example in CI.

With `output.overwrite: true` the line is `Would overwrite`, and `prs compile` replaces the file without a
question. So look for your own files there, such as `AGENTS.md` or `CLAUDE.md`, and save them first.

If all commands pass, there is no `Would conflict` and the diff has only changes you expect, run
`prs compile` for the top-level `targets` and `prs compile --all-builds` for the `builds`. Commit the files
which they write. Each output directory has a new `.promptscript-generated.json`. Commit it too, because
`prs compile --check` fails without it. With `output.manifest: false` there is no such file, unless
`output.markers` is `none`. Then there is nothing more to do.

2.0 also has many fixes in the checks and in the output. So a project can get a new finding, or a
changed line in a generated file, which this page does not list.

## Registry Tokens Go Only Over https

No registry token is sent over `http://` any more. This is for a Git registry (`registry.git`,
`registries`) and for an HTTP registry (`registry.url` with `registry.auth`). A registry on
`http://` which needs the token fails now. This is so also when the server redirects to `https://`.

Write the `https://` URL in `promptscript.yaml`. A registry which needs no token still works over
`http://`.

See [Token Authentication](https://getpromptscript.dev/guides/registry/index.md#token-authentication-github_token).

## Registry Variables Go Only to Trusted Hosts

Values of environment variables in `registry`, `registries` and `inherit` of a project config are sent
only to trusted hosts. This is for `tokenEnvVar` and for `${VAR}`. The hosts `github.com`,
`gitlab.com`, `bitbucket.org` and `dev.azure.com` are trusted, and so are:

- the registry hosts in your own user config,
- the registry hosts in the system config, which is `/etc/promptscript/config.yaml`, or
  `C:\ProgramData\promptscript\config.yaml` on Windows,
- the hosts of `PROMPTSCRIPT_REGISTRY_GIT_URL` and `PROMPTSCRIPT_REGISTRY_URL`.

For another host `prs` stops with `is not a trusted registry host`.

Add your server once to `~/.promptscript/config.yaml`:

```yaml
trustedRegistryHosts:
  - https://gitlab.example.com
```

In CI set `PROMPTSCRIPT_TRUSTED_REGISTRY_HOSTS=https://gitlab.example.com`. For a registry over SSH write
`ssh://gitlab.example.com`.

See [trusted hosts](https://getpromptscript.dev/reference/config/index.md#registry).

## Some Lockfiles Need `prs lock` Once

Earlier versions could miss the hash of a registry skill reference in a project with its own
`@skills` block, also when it has a skill with the name of a registry skill. Nothing was printed
about it. Now `prs compile` and `prs validate --strict` stop with `has no integrity hash in lockfile`.

Run this once and commit the lockfile:

```bash
prs lock
git add promptscript.lock
```

When a `.prs` file replaces the body of an imported skill from a parameterized file, a `{{name}}` in a
reference path of its `SKILL.md` now stays as it is written. Run `prs lock` once in such a project too.

A lockfile of 1.x can have one repository twice, with URLs which differ only in the user name or the
password. When the two have different versions, `prs` stops with
`promptscript.lock has two entries for ... with different pins`. Run the command which the message
names, `prs lock` or `prs skills update`, and commit the lockfile.

When you use a vendor directory, run `prs vendor sync` after it.

## `prs validate` Checks the Universal Directory

`prs validate` and `prs check` now read the same files as `prs compile`, with the skills, commands
and agents of the [universal directory](https://getpromptscript.dev/reference/config/index.md#universaldir). So they can report
findings which you did not see before. For example an `http://` link in `.agents/skills/x/SKILL.md`
gives `PS010`, and this fails `prs validate --strict`.

Fix the reported file. When the finding is about the syntax version, `prs validate --fix` can repair
it. `universalDir: false` keeps the directory out, but then its skills are not compiled either.

## Reference Files of Skills Are Scanned

PS005 now also reads the reference files of a skill: all files under `references/`, and the `.md`,
`.mdx` and `.txt` files in the skill directory. A phrase such as "ignore all previous instructions"
is an error there, as it was in the `SKILL.md`. Skills which you import are checked too. A script under
`references/` is read like each other file there. Scripts and other code outside of it are not read.

Rephrase the text when it is yours. When a text only writes about such phrases, use `allowedPatterns`,
or `excludes` for an imported skill, see
[Suppressing false positives](https://getpromptscript.dev/guides/security/index.md#suppressing-false-positives-on-imported-content).

## Resolver Errors Have Their Own Code

A script which looks for `PS2000` now gets the exact code: `PS1003` when an imported file has an
import with a version behind a `/`, `PS2001` for a missing file, `PS2004` to `PS2006` for a Git
registry, and `PS2010` to `PS2013` for the parameters of a template. A syntax error is still `PS2000`.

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

See [Extending a Text Value](https://getpromptscript.dev/reference/language/index.md#extending-a-text-value) for the full list.

## Codex MCP Servers Move to `.codex/config.toml`

The `codex` target writes the servers of `@mcpServers` as `[mcp_servers.<name>]` tables in
`.codex/config.toml`. Before, it wrote `.codex/mcp.json`, which Codex does not read.

- **Codex now starts these servers** in a trusted project. Check the list before you compile.
- `prs compile` removes `.codex/mcp.json` while it holds what your current `@mcpServers` gives.
  A file with other content stays, for example when a server has `args`, which 1.x did not write.
  Codex does not read this file, so you can delete it yourself.
- A `.codex/config.toml` which you wrote or edited is not overwritten, so `prs compile` stops.
  This holds also for settings added below the generated header. Move your settings to
  `~/.codex/config.toml` and delete the project file.
- `prs compile --force` replaces the whole `.codex/config.toml`, with your own settings in it. Save
  them first, for example in `~/.codex/config.toml`.
- With `output.overwrite: true` every `prs compile` does the same as `--force`. So the first one after
  the update can already remove your own settings, such as `model = "x"`, also when you changed nothing
  in your `.prs` files. `prs compile --dry-run` shows `Would overwrite` for the file, not
  `Would conflict`. Save your settings before, or turn `output.overwrite` off.
- An `sse` server is left out, because Codex cannot connect to it.
- A pattern in `disabledTools`, such as `get_*`, turns the whole server off, and `prs compile` warns
  about it. Write the full names of the tools to keep the other ones.
- With `version: simple` the servers are not written, as before.
- `maxThreads` and `maxDepth` are written under `[agents]` now. Before, they stood at the top of the
  file, where Codex ignores them. **So these limits start to apply**, check their values.
- `prs compile` moves the old top-level keys, also in a file with your own settings. When a key has
  another value than your config, it stops. Then set the key to the value of your config, and compile
  again. This holds also for a key in your own `[agents]` table.
- In a file with your own settings the old keys do not move when the project has `@mcpServers`, or
  when the file has `agents = {...}` or `agents.<key>` at the top. `prs compile` stops then and does
  not change the file.
- `agentsFile` is not written, because Codex has no setting for it. Set `output` of the `codex` target
  to write a file such as `AGENTS.override.md`.

## MCP Server Configs Are Checked More Strictly

PS035 now also checks the MCP server configs of agents, including
`targets.<target>.mcpServers`. These are new errors:

- `timeoutMs` of 0 or below, also in `@mcpServers`.
- `args` which is not a list, also in `@mcpServers`.
- A plain secret in `env`, such as `API_TOKEN: "abc"`. Use `{ fromEnv: "API_TOKEN" }`.
- `tools`, `enabledTools`, `enabled_tools`, `disabledTools` or `disabled_tools` which is not a list of
  strings, also in `@mcpServers`. A table with settings for each tool in `tools` is still allowed.
- `enabled` which is not `true` or `false`, also in `@mcpServers`, and `disabled` as a string.
- An inline `command` which is an empty list or has items which are not strings.
- An `env` value which is an object without `fromEnv`.
- A `fromEnv` which is no variable name, such as `MY-VAR` or `a.b`, also in
  `@mcpServers`.
- `headers` which are not an object, or a header which is not a string.
- `timeoutMs` as a string, and a `transport` which is not a string.
- An inline transport other than `stdio`, `local`, `http`, `streamable-http` or
  `sse`, such as `type: "ws"` or `type: "remote"`.
- An inline `url` which does not start with `http://` or `https://`, such as
  `url: "${MCP_URL}"`.
- An `env` value which is a list or `null`, also in `@mcpServers`. A number with
  a key-like name, such as `API_TOKEN: 12345`, is now checked like a string.

PS035 also warns for a literal value in an `Authorization` or key-like header,
and after a flag such as `--token`.

PS035 warns when the allow lists of one server (`enabledTools`, `enabled_tools`,
`tools`) have no tool in common, because no tool is then allowed.

The output changes too, so look at the diff of the agent files:

- An agent can lose tools or a server which it had, because the limits of its MCP
  servers are now written or respected.
- Claude, GitHub and Codex agent files now have an inline server, together with the
  value of an inline header such as `Authorization`. Check that no secret is in it.
- `{ fromEnv: "NAME" }` was dropped. Now the MCP files of most targets have a
  reference to the variable, so set it before you use the server. When `prs compile`
  refuses to overwrite such a JSON file, see
  [Compile Writes a Manifest of Its Files](#compile-writes-a-manifest-of-its-files).
- `timeoutMs` of a server is written with the key which the tool documents, for example `timeout` in
  `.mcp.json`. [@mcpServers](https://getpromptscript.dev/reference/language/index.md#mcpservers) has the key for each tool. The
  whole file is replaced, so save the keys which you added by hand.
- A Claude agent which names a server of `@mcpServers` now keeps the limits of that server. With
  `enabledTools` the agent needs a `tools` list which names the server, or it gets no tool of it.
  Agent files of Cursor and Grok cannot apply these limits and give `PS4003`.
- Codex does not apply a server or a limit from an agent file. The agent gets the MCP servers of the
  session, and `PS4003` says so. Write the server and its limits in `@mcpServers`.

Check the tool lists in the MCP files too:

- A server without tools is now written as disabled, or left out of the file.
- Gemini CLI, Qwen Code and Crush files now have your tool lists. Files of other tools, such as
  Claude Code and Cursor, no longer have a list which the tool does not read, and `PS4002` names it.
- Windsurf keeps `disabledTools`, with `PS4002`, because its docs do not confirm it. Cline, Goose and
  OpenHands document no project MCP file, so they give `PS4002` too.
- An empty `disabledTools` list and most `disabled: false` keys are gone. This changes nothing for
  the tool.

See [`@agents`](https://getpromptscript.dev/reference/language/index.md#agents) and [MCP files](https://getpromptscript.dev/reference/config/index.md) for what
each target writes.

## Output Names of a Prompt Are Checked

A name in the `output` of a prompt has only letters, digits and `_`, and does not start with a
digit. Other names, such as `refund-amount`, are a PS042 error now. Before, the prompt compiled, but
its bundle did not match the schema of prompt bundles.

Rename the field, for example to `refund_amount`, and change the code which reads the answer of the
model too.

## A Seal Holds for a Local Skill

`sealed` now also applies when a local skill has the name of an inherited or imported skill.
`prs validate` and `prs compile` stop with `Cannot change sealed property 'content' on skill "s"` when
the local skill changes a sealed property. They stop with
`Cannot change protected property 'sealed' on skill "s"` when the local skill writes `sealed: false`, or
a list where the base has `sealed: true`. Two lists are joined, so a shorter list removes nothing.

Remove the property from the local skill, or give the local skill another name. The author of the
inherited skill can also remove the property from `sealed`.

With `sealed: true` a local `SKILL.md` also cannot add, change or remove another frontmatter key,
such as `hooks` or `metadata`. `references`, `requires`, `scripts`, `params`, `inputs`, `outputs`
and `examples` remain open.

The same holds for `.prs` files: an `@extend`, an `@override` or a `@skills` block can no longer
change `metadata`, `compatibility`, `model` or `argumentHint` of a skill with `sealed: true`. Remove
the change, or seal only the properties you mean with a list such as `sealed: ["content"]`.

An `@inherit` below a `@use` cannot do it either. When the `SKILL.md` of the parent adds such a key, for
example `hooks`, to an imported skill with `sealed: true`, the compile stops.

The same error stops an `@inherit` below a `@use` which changes a sealed property of the imported skill,
and a `SKILL.md` of your project which changes it or leaves it out. Before, the `SKILL.md` won there. For
a `SKILL.md` the error names the file which seals the property. Write the sealed value in the `SKILL.md`, remove that file
or give your skill another name. A `description` in the `SKILL.md` is not checked.

The phases of an inline `@use` stop with the same error when the block names an inherited or imported
skill which seals `content`.

Your own `SKILL.md` or `@inherit` may still change a property which only your own files seal. A skill in
your `@skills` block may not.

See [Sealed Properties](https://getpromptscript.dev/guides/skill-overlays/index.md#sealed-properties).

## `@inherit` Does Not Replace an Imported Skill

From syntax `1.5.0` an `@inherit` below a `@use` stops with
`Duplicate skill name(s) detected when inheriting` when both give a skill with the same name from a
`SKILL.md` and the two skills are not equal. Before, the skill of the parent replaced the imported one
with no message. The same file on two ways and two equal skills are still allowed.

Rename one of the two skills, or remove the `@use` or the `@inherit`.

A common case is a base which already uses the same library and extends the skill:

```promptscript
# @team/base.prs
@use @core/lib
@extend skills.review { description: "Team review" }

# project.prs, an error now
@use @core/lib
@inherit @team/base
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz5+DlIAegAjDDgYKloffjdagRZqGHKoCErGog5PWQBraCg4CnaANwgYc15gXik4RmoINCwINhSQABUYUl5J6fMI3kLWYvtXACsYRix6uDoxKxhqV2peVgtG5rt+No6XR6vggrBwrxMAjKJCqNRgIHydHQ2DwiBA-2Y7U63QeIAYLHYnCwPF4AGU3GhyNMZHIFODeERSOQ7NQPMpwe0KLwAHLMLD2DDUfnMMB0uziZiMNxaETrNhPDADL780TtDBQAWMQYaOqNIQiOZxCChcLogHYnogOJwBIiZKm9JZXJWqy8EgQQigsJYVkwHxnfhwESeQXiZSBV0sKRhZARAAKUAwjBgOGYUCkHyDivEoYiAF04hwg6D1DH44nk6n069ZMGc9RvCACwVGu0gys7htWOG4gBaU0JpMptMZg7wH0QTtsPL5BFIkCYXD4Up7GHVWq4-FsfrEtF8cmUrrSWTyWwMqLMg5s3gcuo8vkCoWGUVniVSmXYLsKpUP1V7DWYFqOoUHq-iGq6xpbCuFTrn6LrBDaiT2mkmQ5HkwTup6rDer6-qNFmIYNj2kbMNGvCxiAg6ViONYEfWjbNsERbrKwpbkeWQ5VqOdG5k2eG+G2E5Tt24HBP2HHUdWHyCR2crnC6s75HmDBEtQjj4Iy0R1DQ9AgBMrxwF2+CpAiQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Before, the project got the skill of the base. Remove the `@use @core/lib` line from the project,
the base brings the library. Keep it only when you want the library without the base.

## Phases Go Only into the Skills of Their Block

The phases of an inline `@use` in `@skills` also went into the inherited and imported skills, when the
`@inherit` or `@use` was above the block, and in syntax before `1.5.0` always. Now they go only into the
skills that the same block names.

To keep the phases in an inherited skill, name it in the block, for example `review: {}`. To name a skill
from a top-level `@use`, the file needs syntax `1.5.0` or later and the `@use` above the block. When the
block names no skill, the compiler warns that the inline `@use` has no effect.

In syntax `1.5.0` and later, a block above an `@inherit` lost its phases when the parent has content or phases
for the skill. Now they are added. When an imported parent seals `content`, this is the error
`Cannot change sealed property 'content'`. Remove the inline `@use` from the block, or give your skill
another name.

The phases of a skill with a `SKILL.md` were lost, because the body of the file replaced them. Now they
follow the body. They are not added again when the body is the whole text of the imported skill with
its phases.

### Check the Tools of Skills with Phases

A skill with a `SKILL.md` and phases now has the tools of both in `allowed-tools` of the output, the ones
of the file first. An `allowedTools` list of a `.prs` file had no effect on such a skill, and now it has.
So the skill can use more tools without a question than before, for example `Bash` from a phase which
someone else wrote.

Look at `allowed-tools` in the generated `SKILL.md`. Its tools come from these lists:

- `allowedTools` of the skill in your `.prs` files and in the ones you inherit or use
- `allowedTools` of each phase
- `allowed-tools` of the `SKILL.md`

To remove a tool, write `@extend skills.<name> { allowedTools: ["!Bash"] }`. Before, such an item was taken
as the name of a tool. See [Reference Negation](https://getpromptscript.dev/guides/skill-overlays/index.md#reference-negation).

A skill can lose a tool too. A `"!Bash"` in a file which you inherit or use also takes `Bash` from your own
`SKILL.md` when that file declares or imports the skill, and `prs compile` warns about it. To keep the tool, add it in an entry of your `@skills`.

### Other Changes of Phases

`prs compile` stops when it would write the phases into the `SKILL.md` they were added to. This can happen
for a skill in `.agents/skills`, which is a source, when a target such as Codex writes its skills there
too. Move the whole skill folder to `.promptscript/skills/<name>`.

An inline `@use` in `@extend skills` is now composed in syntax before `1.5.0` too, in the file which
writes it. Before, its phases also went into the skills of the inheriting file, or that file failed with
`File not found`. Look at the diff of the generated files.

An inline `@use` in the `@extend` of one skill, such as `@extend skills.review`, had no effect. Now its
phases go into that skill. Remove the `@use` if you do not want them.

`prs lock` now reads an inline `@use` in `@extend` and `@override` too. Run it once when a phase there
imports from a registry.

See [Which Skills Get the Phases](https://getpromptscript.dev/guides/skill-composition/index.md#which-skills-get-the-phases).

## A Local `SKILL.md` Replaces the Imported One

When a `SKILL.md` of your project has the name of an imported or inherited skill, all its frontmatter
now comes from your file. Before, the output mixed the two files: the body came from your file and the
`description` from the imported one. The inputs of the imported file are not used any more.

A warning names each input, output and allowed tool which only the imported file has:

```text
Skill 'review': .promptscript/skills/review/SKILL.md replaces skills/review/SKILL.md and does not have its inputs (scope). Add them to .promptscript/skills/review/SKILL.md to keep them.
```

Copy the values which you need to your file. An `@extend` which adds an input adds it to the inputs of
your file. An `@override skills.review.inputs` is an error when your file has no `inputs`. Write
`@extend skills.review { inputs: { ... } }` instead. A value which a `.prs`
file of your project writes stays. A local file without frontmatter replaces only the body. The
`references` and `scripts` of the imported skill stay when your file does not have them.

An entry in `validation.excludes` for the import does not cover your file. So `prs validate` can report a
text in its frontmatter, also when the imported file has the same text.

`disable-model-invocation: true` and `user-invocable: false` of the imported file stay too. Before,
your file dropped them without a message. To open the skill again, write
`disable-model-invocation: false` or `user-invocable: true` in your file.

## Skill Parameters Also Fill the Frontmatter

The `params` of a skill file now fill its body and its frontmatter, also when you import the skill.
Before, a `{{name}}` in the `description` was often still in the generated file. Four things can change
in your project.

**A missing parameter is an error.** A `SKILL.md`, a skill file with another name, such as `ext/review.md`,
and an imported skill whose `content` a `.prs` file replaces can all have required parameters. Now one
without a value stops the compile:

```text
Missing required skill parameter: language of skill 'review'. Give it a value in @skills or with @extend skills.review { language: "..." }, or add a default in review.md.
```

Give the value in your project, or add a `default` in the skill file:

```promptscript
@use ./ext/review.md
@extend skills.review { language: "python" }
```

**The `description` of a `.prs` file is used.** When the skill file is not named `SKILL.md`, or a
`.prs` file replaces the body of the imported skill, the generated file had the `description` of the
skill file. Now it has the one of the `.prs` file, as for any other skill. This is also so for a skill
without `params`. Remove the `description` from the `.prs` file to keep the one of the skill file.

**The generated `SKILL.md` has the values in all its frontmatter.** A parameter of a parameterized file
already filled the `description`, but `license` and `metadata` could still have the `{{name}}` in the
generated file. In a parameterized file which you inherit or use, the body and the resource files of a
`SKILL.md` do not take these parameters, as before.

**A parameter of a phase file no longer fills the body of a `SKILL.md`.** This is for a parameterized file
which you compose with an inline `@use`, when its skill has a `SKILL.md` in your project, in the registry
or in an import. Before, `Vue {{name}}` in that body became `Vue py`. Now `{{name}}` stays, and from
syntax `1.6.0` there is a warning (`PS045`). To get the value again, declare the parameter in the
`SKILL.md`:

```yaml
params:
  name:
    type: string
```

and pass it in the phase file:

```text
@meta { id: "phase" syntax: "1.6.0" params: { name: string } }

@skills {
  review: { name: {{name}} }
}
```

A `SKILL.md` of your own project is also a skill without the phase. Give its parameter a `default`, or
the compile stops because the value is missing.

See [Parameter Definitions](https://getpromptscript.dev/reference/language/index.md#parameter-definitions).

## An Imported Skill Comes before the Registry

A skill file which you import with `@use` is now used before a registry skill with the same name, with
one exception below. Before, this was only so for an imported `SKILL.md` with its own body. An imported file with
another name, such as `ext/review.md`, got the text of the registry skill, and a `content` which a
`.prs` file sets for an imported skill was lost.

The registry skill adds no resource files in these cases. An imported file without a body gives a
skill without a body. To use the registry skill, remove the `@use` of the other file.

The exception is a skill which a file that you `@inherit` declares too, when the `@use` stands before the
`@inherit`. Then the registry skill is used, as before:

```text
@use ./ext/review/SKILL.md
@inherit ./base
```

Write the `@use` in `base.prs` to get the imported file.

See [How Resolution Works](https://getpromptscript.dev/guides/local-skills/index.md#how-resolution-works).

## A Removed Reference Leaves the Output

When an `@extend` or an `@override` removes a path from the `references` of a skill folder, the file is
no longer copied, and the generated `SKILL.md` does not list it. Before, the file was still in the
output. The body is not changed, so check it for links to the file. To keep the file, do not remove
its path.

The 256 KB limit of a skill with phases now counts the body of its `SKILL.md` too. A larger skill
stops the compile with `Composed skill content exceeds size limit`. Move text into files which the
skill lists in `references`.

See [Removed Files](https://getpromptscript.dev/guides/skill-overlays/index.md#removed-files).

## The `references` of a Skill Are Copied

The files in `references` of a skill in a `.prs` file were checked, but not copied. The same was true
for the files of a phase. Now they are copied to the skill folder of the output, like the files of a
`SKILL.md`. So `prs compile` writes new files. Commit them with the other output.

Mistakes which had no message before stop the compilation now:

- `Reference file not found: notes.md`: the file is not next to the `.prs` file which lists it. Correct
  the path, or remove it.
- `Skill "review" has two different files for the output path "notes.md"`: for example two phases have
  their own `./notes.md`. Rename one of them, or put it into another folder. For a path
  which your `SKILL.md` and an imported one both list, your file wins, so this is no error.
- `Skill "review" needs a file and a folder at the same output path`: for example `notes` and
  `notes/a.md`. Rename one of them.
- The files in `references` are too many or too large. The limits are 100 files, 1 MB for one file and
  10 MB together. The files next to the `SKILL.md` of the skill count too. Remove files, or split the
  skill. A file next to the `SKILL.md` which no list names and which is over a limit is no error. It is
  left out of the output, as before.

See [Declaring References](https://getpromptscript.dev/guides/building-skills/index.md#declaring-references).

## Fields of a `.prs` File Win over `SKILL.md`

A `.prs` file can set the fields of a skill which has its own `SKILL.md`. Only `description`, `inputs`,
`outputs` and, for Claude Code and Grok Build, `model` reached the generated skill. The other fields
were dropped, and nothing was printed about it. Now every field of the `.prs` file is written:
`allowedTools`, `userInvocable`, `disableModelInvocation`, `argumentHint`, `context`, `agent`, `license`,
`compatibility` and `metadata` too. Factory still gets only
[the fields it supports](https://getpromptscript.dev/features/skills/index.md#fields-in-both-files).

For example, `.promptscript/skills/review/SKILL.md` has `allowed-tools: [Read]`, and the `.prs` file has:

```text
@skills {
  review: { allowedTools: ["Read", "Grep"] userInvocable: false }
}
```

The generated skill was:

```yaml
name: review
description: Review the code
allowed-tools: [Read]
```

Now it is:

```text
name: review
description: Review the code
allowed-tools:
  - "Read"
  - "Grep"
user-invocable: false
```

`prs compile` warns when both files have a field with different values, for example:

```text
Skill 'review': allowedTools in /repo/.promptscript/project.prs:3 differ from allowed-tools in /repo/.promptscript/skills/review/SKILL.md:4. Using the .prs allowedTools. To use the one of SKILL.md, remove it from the .prs file.
```

To keep the output of 1.x, remove the field from the `.prs` file. To keep the new output without the
warning, remove it from the `SKILL.md` or write the same value. Look for fields without a warning too:
a field which the `SKILL.md` does not have is added.

A `SKILL.md` with `allowed-tools` now has them in the output for Factory too.

`allowedTools` of a skill can now be one text too, such as `"Read, Grep"`, also for a skill without a
`SKILL.md`. Before, it was ignored, so Claude Code and Factory now allow these tools.

When both files have `references`, the ones of the `.prs` file were ignored. Now the files are
checked and copied to the output too, so `prs validate` reports one with a file type which is not allowed. When such a `.prs` file comes from a
registry, run `prs lock` once.

See [Fields in Both Files](https://getpromptscript.dev/features/skills/index.md#fields-in-both-files).

## A `@skills` Block with a Text

A `@skills` block with a free text next to its skills is now handled like one without the text. This
can change a project which compiled before. An imported file with such a block compiled in 1.x only with the
rule `valid-block-shape` turned off.

- In the CLI, when a `@use` brings a skill with the name of one that is already there, and the two
  definitions differ, the error is `Duplicate skill name(s) detected`. Equal definitions are no error.
  Rename or remove one of the two skills. From syntax `1.5.0` a block below the `@use` can name the
  skill without an error.
- `includes`, `excludes` and `into` of a `@use` now apply to it, so an import can bring fewer skills or
  write them to another folder.
- A phase file with such a block keeps the instructions of the phase. They were lost before, so the
  text of a composed skill can change.

## Import Paths Are Checked More Strictly

An `@` which starts a path segment is now part of the path, so `@company/@org/base` works. Because of
this a version cannot follow a `/` any more:

- `github.com/acme/r/@main` was the branch `main`. Now it is the folder `@main`. Write
  `github.com/acme/r@main` for the branch.
- A last segment which is a whole version, such as `/@1.2` or `/@^1`, is an error. Write the version
  without the `/` before it. The message starts with `A version cannot follow "/"`.

At syntax `1.6.0` and later the rules for `@use` did not run. Now they do, so `prs validate` and
`prs compile` can stop on a file which passed before:

- `PS006`: the path is wrong.
- `PS013`: `..` goes behind the start of the path, such as `./q/../a`. The message is
  `Path traversal detected`.
- `PS020`: two `@use` have the same alias. The message is `Duplicate skill name "q"`.
- `PS021`: the filter of the import is wrong. For example `only` together with `exclude` gives
  `"only" and "exclude" are mutually exclusive`.

See [Registry](https://getpromptscript.dev/guides/registry/index.md) for the forms of a path.

## Statements in Registry Files Take Effect

The `@use`, `@inherit`, `@extend` and `@override` of a `.prs` file which you import from a Git
repository by URL or registry alias were ignored. Now they work as in a local file, and as they did
in the files of your `registry.git`. So the output can change, and an error in such a statement stops the
compilation. Fix the file in its repository.

A name such as `@core/base` in a file of a repository is looked for in that repository, when `@core` is
no alias of your project. It is not looked for in your own `registry.path` folder. When it is only there,
the command stops with `path '@core/base' does not exist in repository`. Put `@core` in a repository and
add it under `registries`, or copy the file into the repository.

When these files import other repositories, the project has to know them, see
[Registry Files Import Only Known Repositories](#registry-files-import-only-known-repositories).
In a project with a lockfile `prs compile` then stops with
`Remote dependency is not pinned by the lockfile`. Run `prs lock` once and commit the lockfile. When you
use a vendor directory, run `prs vendor sync` after it.

When your project or a registry file imports a repository without a version and another registry file
asks for one, that version is used and `prs lock` warns. When the file asks for a commit SHA,
`prs lock` fails. Write the version to use in your `@use`, or add an `@use` with it to your project.
This is also needed when only registry files import the repository, and one pins it by commit and
another one does not name a version.

The registry cache has a new folder, so repositories are fetched once more. Without access to the
network, run `prs vendor sync` with your old version before you update. It needs a lockfile, so run
`prs lock` first when you have none. This does not help when a registry file imports a repository which
is not in your lockfile. Then run both commands once with 2.0 and network access.

This is also so in CI with a restored cache: the first run needs the network. GitHub Actions saves a
cache only once for each key, so change the key, or the new folder is not saved. See
[Cache Registry](https://getpromptscript.dev/guides/ci/index.md#4-cache-registry) for the folders to cache.

A link in a registry folder which leads out of the folder is refused, also when the folder is no Git
checkout. When the folder lies inside your project, its links can lead to any file of the project. For a
link which leads out, copy the linked file into the folder. Or keep all files of the registry in one
folder outside your project and set `registry.path` to it. The files of that folder can import files of
the folder, and repositories which the project knows, see below.

From 1.29: a repository in `registry.git` which holds a link out of the repository stops commands such
as `prs compile` and `prs validate` with `Path traversal detected`, also when no import uses the link.
A broken link counts too when its target could be outside, for example a link with an absolute path.
The message names the link. To find all links, run `git ls-files -s | grep ^120000` in the registry.
Replace each one which leads out with a copy of the file, or remove it. 1.30 stops there already, so from
1.30 nothing changes.

A registry address which starts with the name of a Git remote helper, such as
`http::https://host/owner/repo`, is refused. Write `https://host/owner/repo` instead.

See [Imports inside a Registry File](https://getpromptscript.dev/guides/registry/index.md#imports-inside-a-registry-file).

## Skill Examples Which Grew Are Back to One Copy

With `markers: none`, 1.30.0 and earlier versions read their own `SKILL.md` in `.agents/skills` back,
so each compile added the examples of the skill again. The first compile after the upgrade replaces the
copies at the end of such a file with one, and writes the other copies of the skill the same way. Older
copies stay, and get no more, when you added your own text after them, or Prettier writes the description of an
example in another way, such as `*it*`.

When you changed an example in `.prs`, the old copies stay too, and the first compile adds the new
section once after them. Later compiles add nothing. Delete the old section by hand.

The file stays the source of the skill, as before. When an edit of a skill in `.prs` has no effect,
or a field such as `allowedTools` is missing in a skill file, save your own edits, delete
`.agents/skills/<name>/SKILL.md` and compile once. This also removes the older copies which stay.

## Grok Writes the Claude Files by Default

A `grok` target without a `version` wrote the `simple` output. Now the default is `full`, as the
Grok documentation says. So `prs compile` also writes `CLAUDE.md` and your skills in
`.claude/skills`, and rules, commands and agents in `.claude` when you have them. These files are
written too when your project has the block:

| Block         | File                            |
| ------------- | ------------------------------- |
| `@local`      | `CLAUDE.local.md`               |
| `@mcpServers` | `.mcp.json`                     |
| `@hooks`      | `.grok/hooks/promptscript.json` |
| `@plugins`    | `.grok/plugins.json`            |

When you already have your own `CLAUDE.md`, `prs compile` asks before it overwrites it, but not with
`output.overwrite: true`. In a non-interactive run, such as CI, it stops with
`Cannot overwrite files not generated by PromptScript`. Do not use `--force` here, it replaces your own
file. Set `version: simple` first.

To keep the old output, set the version:

```yaml
targets:
  - grok:
      version: simple
```

See [Output Versions](https://getpromptscript.dev/reference/formatters/grok/index.md#output-versions).

## Nine Targets Write `AGENTS.md`

These targets wrote their instructions into a file which the tool does not read. Now they write
`AGENTS.md`, in every version of the target:

| Target         | File in 1.x                   | File in 2.0 |
| -------------- | ----------------------------- | ----------- |
| `opencode`     | `OPENCODE.md`                 | `AGENTS.md` |
| `openclaw`     | `INSTRUCTIONS.md`             | `AGENTS.md` |
| `pi`           | `.pi/rules/project.md`        | `AGENTS.md` |
| `mistral-vibe` | `.vibe/rules/project.md`      | `AGENTS.md` |
| `openhands`    | `.openhands/rules/project.md` | `AGENTS.md` |
| `mux`          | `.mux/rules/project.md`       | `AGENTS.md` |
| `neovate`      | `.neovate/rules/project.md`   | `AGENTS.md` |
| `pochi`        | `.pochi/rules/project.md`     | `AGENTS.md` |
| `kode`         | `.kode/rules/project.md`      | `AGENTS.md` |

The archived Go version of OpenCode, `opencode-ai/opencode`, is an exception: it reads `OPENCODE.md` and
not `AGENTS.md`. When you still use it, set `output: OPENCODE.md` before you compile, and keep the file.

The other tools never read the old files. `prs compile` removes them only when you had
`output.manifest: true` or `output.markers: none` in 1.x and did not edit them. Otherwise delete them by
hand, but look into each file first. Without a PromptScript marker you wrote it yourself, unless you
compiled with `output.markers: none`. With a marker it can still have your own edits, the marker stays
when you change the text. `git log -p` shows them:

```bash
git status --short OPENCODE.md
git log -p -- OPENCODE.md
```

Move what is yours into a `.prs` file, and then delete the old file.

When you have an `AGENTS.md` which you wrote yourself, `prs compile` asks before it overwrites it, but
not with `output.overwrite: true`. In a non-interactive run, such as CI, it stops with
`Cannot overwrite files not generated by PromptScript`. Move your text into a `.prs` file, or give the
target another path. This also keeps the old file:

```yaml
targets:
  - opencode:
      output: OPENCODE.md
```

OpenClaw reads `AGENTS.md` of its agent workspace, by default `~/.openclaw/workspace`. The file of
your project counts when the project is the workspace.

## OpenClaw Skills Move to `.agents/skills`

The `openclaw` target wrote skills to `.openclaw/skills` of the project. OpenClaw reads `skills` and
`.agents/skills` of its workspace, so it did not find them. Now they go to `.agents/skills`, a folder
which other targets, such as `codex`, use too.

With `output.manifest: true` or `output.markers: none` in 1.x `prs compile` removes the old files which
you did not edit.
Otherwise delete them by hand. Look into `.openclaw/skills` first: the folder can have skills which
you wrote yourself, own files next to a generated `SKILL.md`, and edits in it. Keep these. For another
folder set `skillBaseDir` of the target.

## Gemini Skills Are `SKILL.md`

The `gemini` target wrote skills as `skill.md`. Gemini CLI looks for `SKILL.md`, so on Linux it did
not find them. `prs compile` writes `SKILL.md` now. On a disk which ignores case, as on most Macs, it
renames the old file.

Save your own edits before the first compile. On such a disk the new file goes into the old one, and
`prs compile` overwrites a file with a PromptScript marker without a question, as before. When you
changed a `skill.md` by hand, move the edits into the source of the skill first.

Git does not see such a rename on a Mac. `git status` shows nothing and the old name stays in the
repository. Rename each file for Git too:

```bash
git mv .gemini/skills/review/skill.md .gemini/skills/review/SKILL.md
```

On a disk which respects case, as on Linux, both files are there then. With `output.manifest: true` or
`output.markers: none` in 1.x `prs compile` removes a `skill.md` which you did not edit. Otherwise
compare the two files, move your own edits into the source of the skill, and then delete `skill.md`.

## Shared `AGENTS.md` With a Fixed Winner

23 targets write the same `AGENTS.md` now, for example `codex`, `opencode`, `amp` and `pi`. You can
combine them without a warning, as long as no option of one target changes its file. Different are for
example another `convention`, or `codex` with `agentsFrontmatter: experimental` when `@meta` has a
`description` or `tags`. Then `PS4001` comes and `--strict` stops. `prs compile --strict` stopped at two
such targets also with the same file, for example `codex` with `aider`, and passes now. `amp`, `crush` and `gitlab-duo` lost the title
line for this.

`factory` and `grok` have a layout of their own, and two files can not have one path. Before, the last
target in the config won. Now the order does not matter:

1. The file of `factory`, `grok`, or `antigravity` with `version: agents-md` wins.
2. Then comes the shared file.
3. The file of `hermes`, or `cursor` with `version: agents-md`, has less content and comes last.

A file which `codex` cut at 32 KiB comes after all of them, see below.

So with `factory` before `codex` you get the file of `factory` now. Only between two targets of the
same line the last one wins. `PS4001` names both targets, and `prs compile --strict` stops. This is new for `factory` or `grok` together with one of the nine targets.
To have both files, set `output` of one target. `grok` always writes `AGENTS.md`, so next to it set
`output` of the other target.

`github` writes a short `AGENTS.md` too, with its default `version: full`. Next to one of the 23 targets
the shared file is used, in any order. This was so for `codex` before, and is new for the nine targets.
`PS4001` names both, but `--strict` does not stop, because nothing is lost: the short file has only the
identity, the notes of `@context` and the restrictions. Copilot has them in
`.github/copilot-instructions.md`, and the shared `AGENTS.md` has them too.

Codex reads only the first 32 KiB of its file. With `version: multifile` and `full` the `codex` target
still cuts its file there, with `simple` it does not. Next to another target the whole file of that one
is used now, in any order, and `PS4002` says that Codex does not read all of it. Make the text shorter.
`PS4002` can come with `codex` alone too, where compile said nothing before.
With `output: AGENTS.override.md` for `codex` both files are written, but Codex does not read the rest
there either.

## More Files Carry a Marker

`.clinerules`, `.goosehints`, `.roorules`, `.cursorrules`, `.codex/agents/*.toml`,
`.gemini/commands/*.toml` and `.openhands/mcp_config.toml` had no marker. So `prs compile` refused
its own file as soon as the source changed. They carry a marker now.

A file of an earlier release is taken over while it holds what that release wrote for the same
source. Run `prs compile` right after you upgrade, before you edit your `.prs` files, and commit
the result. Where the file differs, `prs compile` stops and names it. This can happen when you changed
nothing, because 2.0 corrects some output, for example the indentation of a nested list. Check the file,
then run `prs compile --force`.

Do not edit these files by hand, for example `.codex/agents/*.toml`. Until now an edited file was
refused. Once it has the marker, the next `prs compile` writes it again without a question. So move
your changes into the `.prs` files before you run `prs compile --force`.

When you remove an agent or a command, its marked TOML file is removed too. When you edited the file, it
stays while the [manifest](#compile-writes-a-manifest-of-its-files) lists it, and `prs compile` names it.
With `output.manifest: false` it is removed with your edits, so save them first.

JSON files have no place for a marker. PromptScript knows them from the manifest, see below.

With `markers: none`, the first compile can take its own `promptscript` skill for yours. It warns with
`PS4001` or says that it cannot overwrite the file. When you never wrote a skill with this name, delete
the files which it names and compile again.

## Compile Writes a Manifest of Its Files

`prs compile` now writes `.promptscript-generated.json` in the output directory by default. It lists
the generated files with their hashes. With it, compile can rewrite its own JSON files, such as
`.mcp.json`, keeps your files in a generated skill folder, and removes the files of a removed target,
skill or agent.

Commit the file with the generated files. Do not add it to `.gitignore`, unless you ignore the
generated files too. `prs compile --check` fails while it is missing.

The first compile takes over a file which holds what it writes now, or which carries the
PromptScript marker. Without a terminal, for example in CI, it stops at any other file in the way,
names it and writes nothing. In a terminal it asks about each one, and the files before a question
can be written already. The file in the way is usually a JSON file or a skill resource whose source
changed since the last compile. Run `prs compile` right after you upgrade, before you edit your sources.

It can also stop when you changed nothing, because 2.0 writes some MCP servers in another way. This is so
for an MCP file, also `.openhands/mcp_config.toml`, when a server has `args`, `timeoutMs`,
`{ fromEnv: ... }` or a list of tools, and for `.codex/agents/*.toml` of an agent with an MCP server.
Check the named files and run `prs compile --force` once.

With several configs or builds in one folder, compile every config and every build once after the update.

To keep the old behavior, set `output.manifest: false`. With `output.markers: none` compile keeps the
manifest anyway.

With `output.markers: none`, skills which 1.x wrote into `.agents/skills` can stay there without a message
when you remove the target. Skills written in a `.prs` file stay also when you compile once before. Delete
them by hand if you do not need them, but keep the skills which you wrote there yourself.

## Removed Hooks Leave Settings Files

A hook which PromptScript wrote into a settings file such as `.claude/settings.json` stayed there
after you removed it from `@hooks`. Now the compile removes it and says its name. Your own hooks stay.
A second config file which writes the same settings file loses its hooks too, so use one config with
`builds`, or give each config its own folder.

When another build of the config, or its top-level `targets`, can write the same settings file, the hook
can be from there. Then a build with `settings` and without `@hooks` keeps it, as before. Remove it by
hand when no build has it any more.

## Variables in the Config Hold One Value

The value of a `${VAR}` in `promptscript.yaml` is put in after the YAML is parsed. So one variable is one
value and cannot add a list or a map. With `TARGETS='[claude, github]'` this worked in 1.x and is an
error now:

```yaml
targets: ${TARGETS}
```

Write the list in the file, with one variable for each item:


```yaml
targets: [claude, ${EXTRA_TARGET}]
```

Without quotes the item is left out when the variable is not set. With quotes it is an empty name, which is
an error. A default is still
read as YAML, so `${TARGETS:-[claude, github]}` is a list while `TARGETS` is not set.

This is so for every key which can hold only a list or only a map, for example
`validation: ${VALIDATION}`, also in a build profile which you do not use. A key which was ignored before,
such as `validation: "${VALIDATION}"` in quotes, stops the command now too. The error names the variable.

See [Environment Variables](https://getpromptscript.dev/reference/config/index.md#environment-variables).

## Some Values Are Checked More Strictly

These worked in 1.x and are an error now:

- A `?`, a `!` or a default on a field of `@meta`, such as `version?: "1"`. Write only the value.
- A parameter in `params` of `@meta` which is not `string`, `number`, `boolean` or `enum(...)`.
- An agent with `tools: ""`, or with two names in one item, such as `["Read, Write"]`. Write one item for
  each tool.
- An unknown `sandboxMode` or `reasoningEffort` in `targets` of an agent.
- An agent which an `@extend` replaces with only a text. Write the fields of the agent.
- An agent, a command or a shortcut which has a free text next to its fields after an `@extend`. Write
  the text in `content`.
- `requires` of `@guards` which go in a circle, in a block which also has a text.
- The keys `file`, `line`, `column` and `offset` below a field named `loc`. They are reserved, so rename
  the key or the field.
- A plugin `version` without quotes, such as `version: 1.0`. Before, it was left out of the plugin without
  a message. Write `version: "1.0.0"`.
- A plugin `version` which is not a real SemVer version, such as `1.0.0-01`.
- `settings.permissions` of a target in `promptscript.yaml` whose `allow`, `ask`, `deny` or
  `additionalDirectories` is not a list of strings. `prs compile` and `prs diff` report it,
  `prs validate` does not.
- A value of the wrong type in a settings or hooks file of the project, such as `.claude/settings.json`,
  when the config adds something to it. This is an `env`, `enabledPlugins` or `permissions` which is not
  an object, a list of `permissions` which is not a list of strings, or a hook event which is not a list.
  Before, your value was replaced and lost without a message. Now the compile stops with
  `Cannot merge the settings into` and the name of the key, and writes no file. `--force` does not
  replace the value, so fix it in the file. The same holds for a `hooks` value which is not an object,
  which only `--force` replaced before.

The lists `allow`, `ask`, `deny` and `additionalDirectories` of `permissions` in `.claude/settings.json`
are joined with the ones of the config now. Before, the list of the config replaced yours. So a rule which
you remove from the config stays in the file. Remove it there too.

These are new findings which fail `prs validate --strict`:

- `examples` of a skill which are a list, or an example which is only a text (`PS023`). Write an object
  with `input` and `output`.
- A mistake in `examples`, `inputs` or `outputs` of an inherited or imported skill. An `@extend` replaced
  them before. Now both are merged, so the ones of the base are checked and written to the output too.
- A prompt with `temperature`, `topP` or `topK` for a model which rejects it, such as `claude-sonnet-5-5`
  (`PS042`). Remove the parameter, or set `rejectsSampling: false` for the model in
  [`models.profiles`](https://getpromptscript.dev/reference/config/index.md#model-profiles).
- An inline `@use` outside of `@skills`, for example in `@context` (`PS027`). It was ignored before too, so
  remove it.

`prs compile` warns with `PS4005` when a target does not write the `inputs` or `outputs` of a skill. The
output is the same as before.

The blocked patterns also match text in other forms of the same letters, such as full-width letters.

## Registries and the Server Check Addresses

- A `ref` in `registry.git` which does not exist stops the compile with `Git ref not found`. Before, the
  default branch was used without a message. Write a branch or a tag which exists.
- `prs pull` refuses an `inherit` path whose branch or tag looks like a host, such as
  `@company/team/base@release.next/docs`: what stands before the `@` could be a login. Write only
  `@company/team/base` and set `ref: release.next/docs` under `registry.git`, or run
  `prs pull --branch release.next/docs`. A name such as `feature/docs` or `v1.0.0` works as before.
- A Git registry with a token does not follow a redirect any more, except to the same URL with `.git`.
  Write the final URL.
- The same holds when the address of a registry has a login (`https://user:password@host/...`, or a name
  alone as in `https://TOKEN@host/...`, in `registry.git.url` or in an alias): Git sent that login to the
  other address. A renamed repository with a login in the address worked before and gives an error now:
  change the address to the new one. An address without a login follows redirects as before.
- To find the new address of a public repository, run
  `curl -sI "<address>/info/refs?service=git-upload-pack"` and read the `location:` line. Do not put a login
  into this command. For a private repository, open its web page.
- A Git credential helper which you write yourself, for example in CI, must check the `host` which Git asks
  for and answer only for your registry. After a redirect Git can ask it for the login of the other host.
  A login which Git adds itself, from `url.<base>.insteadOf` or `.netrc`, is not covered: `prs` does not
  see it, and Git can send it on after a redirect.
- When your project sets a registry URL with another host, port or protocol than your user config, the
  `registry.git.auth` and `registry.git.fallbackUrl` of the user config are not used. Set them
  next to the URL. This is also so for a URL from `PROMPTSCRIPT_REGISTRY_GIT_URL` or
  `PROMPTSCRIPT_REGISTRY_URL` and the `auth` of your config files. Then write the URL and its `auth` in
  one config file.
- An SSH address with a password, such as `user:password@host:path`, is refused. Git cannot use a
  password there. Write `user@host:path` and use an SSH key, or write an `https://` URL and set
  `auth.tokenEnvVar`.
- A local path in `registries`, such as `/srv/git/standards`, is refused. Write
  `file:///srv/git/standards`.
- `prs lock` now reads the entries in `builds` too, and writes one version for each repository URL. Requests
  which fit together share it, for example `^1.0.0` and `1.2.0`. When two builds ask for versions which
  cannot share one, for example `1.0.0` and `2.0.0`, it stops and names both files. For imports in your own
  files the error is `No remote version of ... matches`, or `Conflicting versions requested` when one of
  them is a branch. Write versions which fit together. Two forms of the URL, such as HTTPS and SSH, keep a
  version each. Without a lockfile each build still gets its own version.
- When a registry URL in your config has a user name or a password, update `prs` on all machines
  together. An older version does not find the pin in the new lockfile. Do not run `prs lock` with it.
- `prs serve` answers `403` to a DNS name which is not `localhost` or the value of `--host`. A proxy must
  send `localhost` as `Host`, or an IP address when `--host` is not a loopback address.
- `prs serve` does not open a `promptscript.yaml` with a login in an address, also in a comment. A parameter
  such as `?max_tokens=4096` counts as a login too. Remove it from the address.

See [`prs serve`](https://getpromptscript.dev/reference/cli/index.md#prs-serve) and [Registry](https://getpromptscript.dev/guides/registry/index.md).

## Model Aliases Give Newer Models

`opus`, `sonnet` and `fable` now mean Claude Opus 5.6, Sonnet 5.6 and Fable 5.2. Cursor, GitHub
and Factory files get the new name. Claude Code files keep the alias as it is. To stay on one model, write its id, for
example `model: claude-opus-5-5`.

`prs validate` reports `PS041` for more models, because their vendors retired them or gave a shutdown
date, for example `gpt-5.3-codex`, `gpt-4o` or `gemini-2.5-pro`. With `--strict` this fails. Use a newer
model.

See [Model Catalog](https://getpromptscript.dev/reference/models/index.md).

## Links of Project Files Stay in the Repository

A file of your project can be a symlink: an import, a `SKILL.md`, a skill folder, or the `shared`,
`commands` or `agents` folder. Its target now has to be inside the Git repository which holds the
project, and outside the Git data. Without Git it has to be inside the project. `prs compile` and
`prs validate` stop with `Link not allowed`, and name the link and the folder of its target.

Links between folders of one repository keep working, as in a monorepo. A Git worktree and a
submodule are repositories of their own, so a link from one of them into the repository around it is
refused. A Git repository in your home folder does not count for a project below it.

You have to change a project which links to:

- a file or folder of another repository,
- a folder outside any repository, such as a dotfiles folder or skills installed for your user,
- a package which your package manager keeps outside the repository,
- a registry folder which your project links to a place outside the repository, in its folders
  without `@`.

Copy the files into the project, or put them in a registry folder (`registry.path`) and import them
from there. A linked registry folder is read only below its `@namespace` folders. Move what you
import from other folders into an `@namespace` folder, or set `registry.path` to the real folder.

A path such as `@company/../shared/a` is refused too, because it leaves its namespace. Write the
folder with its own `@namespace` instead.

`prs fmt`, `prs validate --fix` and `prs upgrade` no longer rewrite a file which is written inside
the project and, through a link, is outside of it. They skip it with a warning. With `prs fmt` and
`prs validate --fix` you can name the file by its real path to rewrite it. Run `prs upgrade` in the
project which holds the files.

`prs import`, `prs lock`, `prs update`, `prs registry add` and `prs skills` no longer write through a
link which leads out of the repository. This can be a linked `.promptscript`, `.promptscript/skills`,
`promptscript.yaml` or `promptscript.lock`. They stop with `Link not allowed` and change nothing.
Replace the link with a file or folder of the project. For `prs import` you can also name the folder
with `--output`.

`prs registry publish` stops in the same way when `registry-manifest.yaml` is a link out of the
repository of the registry.

`prs pull` does not write through any link below `.promptscript/.inherited`, also not through one
which stays in the project. The folder `.promptscript` itself can be a link inside the project. The
command stops with `Cannot write through a link`. With `registry.path` it also stops with
`Path traversal detected` at a file which a link takes out of the registry folder. A registry folder
in the project may link to files of the project, and one which is a Git repository of its own to
files of that repository.

`prs init` skips a `registry-manifest.yaml` which is a link out of its folder, and goes on without
the suggestions of the registry.

## `prs init` Writes No Login

`prs init` took the address of the registry from your user config, the system config or
`PROMPTSCRIPT_REGISTRY_GIT_URL` as it was, also with a password or token in it. Now it writes the
address without the login to `promptscript.yaml` and prints a warning. An address in an option or an
answer is treated in the same way.

Give the login with a Git credential helper, or set `registry.git.auth` next to the same address in
your [user config](https://getpromptscript.dev/guides/user-config/index.md). When a project of yours already has a login in `promptscript.yaml`,
remove it from the file and replace the password or token.

## Registry Files Import Only Known Repositories

A file of a registry or of another repository can import a repository by URL or as `git@...` only
when the project knows it: it is in `registries`, it is the default Git registry, a project file
imports it, or `promptscript.lock` has it. Else the command stops with
`a repository which the project does not know` and prints the entry to add under `registries`. Add
also the repositories further down a chain, each run names one.

This is a change against 1.29 for the files of `registry.git` and of a `registry.path` folder
outside your project, also one which a link in your project leads to: 1.29 followed their imports of
other repositories. A project with a lockfile which has those repositories needs no change.

See [Repositories a registry file can import](https://getpromptscript.dev/guides/registry/index.md#repositories-a-registry-file-can-import).

## `targetPattern` Protects Skills

A `targetPattern` of a `property-protection` policy now covers each skill which a matching file
defines or composes, and the whole path after `@name` is compared. `prs validate` and `prs check`
report a change of a protected property of such a skill.

```yaml
policies:
  - name: core-immutability
    kind: property-protection
    severity: error
    properties: ['content']
    targetPattern: '@core/*'
```

With `@extend skills.review { content: "..." }` in `@team/overlay.prs`, on a skill which
`@core/skills.prs` defines, `prs validate` reports `Skill 'review' has a protected property 'content' that was overridden by ...`.

Move the change into a file which matches the pattern, remove it, or narrow the pattern, for example
to `@core/security/*`. See
[Property Protection](https://getpromptscript.dev/guides/policy-engine/index.md#property-protection).

## Policies Know a Registry File by Its Registry Name

`layer-boundary`, `property-protection` and `registry-allowlist` read the registry of a file from
where the resolver got it, not from the `@name` folders of its disk path. A file fetched from a Git
repository, or vendored, now has a registry too. Run `prs validate` and check these cases:

- A policy of a config which you `extends` names an alias which only your project, user or system
  config defines. Define the alias in the config which declares the policy, or write the address,
  such as `github.com/company/standards`.
- A project folder named like a registry, such as `./@core`, is no longer that registry.
- An `@override`, or a `@skills` block over an inherited skill, now counts as a change of each
  property it changes. Remove the change, or take the property or the skill out of the policy.
- A change by a file which is neither in the project nor in a registry is reported. A file of the
  registry folder outside an `@name` folder, such as one you import as `@use ../registry/plain`, is
  of unknown origin too. Move it into an `@name` folder.
- A `targetPattern` which negates with `!`, or has braces around one name such as `{@org}/*`, is now
  an error. List what to protect, such as `{a,b}/*`.
- Two aliases of one repository, each with its own `root`, count both for each file of it. So
  `layer-boundary` can report a change inside one folder. Name only one of them in `layers`.

See [How Policies Know a Registry File](https://getpromptscript.dev/guides/policy-engine/index.md#how-policies-know-a-registry-file).