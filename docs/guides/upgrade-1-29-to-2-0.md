---
title: Upgrade 1.29 to 2.0
description: Breaking changes in PromptScript 2.0 which can stop a project which worked with 1.29, how to see if you are affected, and how to fix it.
---

# Upgrade 1.29 to 2.0

2.0 has a few breaking changes. They are all fixes, so most projects need no change in their files.
[What Is New in 2.0](whats-new-2-0.md) shows what you get.

A version range such as `^1.29.0` and the Docker tag `1` stay on 1.x. They do not get 2.0 or later
fixes until you update them.

| Change                                                                                          | You are affected when                                                                                          |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [Compile writes a manifest of its files](#compile-writes-a-manifest-of-its-files)               | every project                                                                                                  |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                       | a registry URL starts with `http://` and the registry needs a token                                            |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                       | your project has its own `@skills` block and imports a registry skill with `references`                        |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory)   | you keep skills, commands or agents in `.agents` or in your `universalDir`                                     |
| [Reference files of skills are scanned](#reference-files-of-skills-are-scanned)                 | a skill has files in `references/`, or other `.md`, `.mdx` or `.txt` files next to its `SKILL.md`              |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)           | an `@extend` writes fields into a value which can only be text, such as `content` of a skill                   |
| [Codex MCP servers move to `.codex/config.toml`](#codex-mcp-servers-move-to-codexconfigtoml)    | you have the `codex` target and `@mcpServers`, or a `.codex/config.toml` which you wrote or edited             |
| [MCP server configs are checked more strictly](#mcp-server-configs-are-checked-more-strictly)   | an agent has its own MCP config, or a server has `args` or `timeoutMs`                                         |
| [Output names of a prompt are checked](#output-names-of-a-prompt-are-checked)                   | a prompt in `@prompts` has a name in `output` with a dash, a space or a digit at the start                     |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                               | your project has a skill or a `SKILL.md` with the name of an inherited or imported skill with `sealed`         |
| [A local `SKILL.md` replaces the imported one](#a-local-skillmd-replaces-the-imported-one)      | a `SKILL.md` of your project has the name of a skill which you import or inherit                               |
| [Skill parameters also fill the frontmatter](#skill-parameters-also-fill-the-frontmatter)       | a skill file has `params`, or a `.prs` file writes the `description` of an imported skill                      |
| [An imported skill comes before the registry](#an-imported-skill-comes-before-the-registry)     | the registry has a skill with the name of one which you import or inherit                                      |
| [A removed reference leaves the output](#a-removed-reference-leaves-the-output)                 | an `@extend` or `@override` removes a path from `references`, or a skill with phases is very large             |
| [The `references` of a skill are copied](#the-references-of-a-skill-are-copied)                 | a skill in a `.prs` file, or a phase, has `references`                                                         |
| [Phases go only into the skills of their block](#phases-go-only-into-the-skills-of-their-block) | an inline `@use` in `@skills` or `@extend skills` adds phases, or such a skill has a `SKILL.md`                |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)               | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                                |
| [Statements in registry files take effect](#statements-in-registry-files-take-effect)           | you import a `.prs` file from a Git repository and it has its own `@use`, `@inherit`, `@extend` or `@override` |
| [Grok writes the Claude files by default](#grok-writes-the-claude-files-by-default)             | you have the `grok` target without a `version`                                                                 |
| [Nine targets write `AGENTS.md`](#nine-targets-write-agentsmd)                                  | you compile for `opencode`, `openclaw`, `pi`, `mistral-vibe`, `openhands`, `mux`, `neovate`, `pochi` or `kode` |
| [OpenClaw skills move to `.agents/skills`](#openclaw-skills-move-to-agentsskills)               | you have the `openclaw` target and skills                                                                      |
| [Gemini skills are `SKILL.md`](#gemini-skills-are-skillmd)                                      | you have the `gemini` target and skills                                                                        |
| [Shared `AGENTS.md` with a fixed winner](#shared-agentsmd-with-a-fixed-winner)                  | two of your targets write `AGENTS.md` with different content                                                   |
| [More files carry a marker](#more-files-carry-a-marker)                                         | you compile for `cline`, `codex`, `gemini`, `goose`, `roo`, `openhands` or the `legacy` version of `cursor`    |

## Check Your Project

Each `PS` code of this page is explained in [Diagnostic codes](../reference/diagnostics.md).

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

When a `.prs` file replaces the body of an imported skill from a parameterized file, a `{{name}}` in a
reference path of its `SKILL.md` now stays as it is written. Run `prs lock` once in such a project too.

## `prs validate` Checks the Universal Directory

`prs validate` and `prs check` now read the same files as `prs compile`, with the skills, commands
and agents of the [universal directory](../reference/config.md#universaldir). So they can report
findings which you did not see before. For example an `http://` link in `.agents/skills/x/SKILL.md`
gives `PS010`, and this fails `prs validate --strict`.

Fix the reported file. When the finding is about the syntax version, `prs validate --fix` can repair
it. `universalDir: false` keeps the directory out, but then its skills are not compiled either.

## Reference Files of Skills Are Scanned

PS005 now also reads the reference files of a skill: all files under `references/`, and the `.md`,
`.mdx` and `.txt` files in the skill directory. A phrase such as "ignore all previous instructions"
is an error there, as it was in the `SKILL.md`. Skills which you import are checked too. Scripts and
other code are not read.

Rephrase the text when it is yours. When a text only writes about such phrases, use `allowedPatterns`,
or `excludes` for an imported skill, see
[Suppressing false positives](security.md#suppressing-false-positives-on-imported-content).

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
  A file with other content stays, for example when a server has `args`, which 1.29.1 did not write.
  Codex does not read this file, so you can delete it yourself.
- A `.codex/config.toml` which you wrote or edited is not overwritten, so `prs compile` stops.
  This holds also for settings added below the generated header. Move your settings to
  `~/.codex/config.toml` and delete the project file.
- `prs compile --force` replaces the whole `.codex/config.toml`, with your own settings in it. Save
  them first, for example in `~/.codex/config.toml`.
- An `sse` server is left out, because Codex cannot connect to it.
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
- `tools`, `enabledTools` or `disabledTools` as a string, and `disabled` as a string.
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
`tools` list which names the server, or it gets no tool of it. Agent files of Cursor and
Grok cannot apply these limits and give `PS4003`.

Claude, GitHub and Codex agent files now have an inline server, together with
the value of an inline header such as `Authorization`. Check that no secret is in
it. Factory and Cursor write only the name of the server, with `PS4003`, so
define the server in `@mcpServers` for them.

Other changes in the output:

- A Factory droid no longer gets a server which its entry limits. For example,
  `gh: { enabledTools: ["read"] }` was `mcpServers: ["gh"]` and is now
  `mcpServers: []`, with `PS4003`.
- A GitHub agent no longer gets a server which is disabled. Its servers now have
  `headers` and `tools`, which is `["*"]` without `enabledTools`. A `${NAME}`
  or `$NAME` without the `COPILOT_MCP_` prefix is reported with `PS4003`.
- `{ fromEnv: "NAME" }` was dropped. Now the MCP files of Claude Code, Cursor,
  VS Code, Factory, Gemini CLI and Qwen Code have a reference to the variable, so
  set it before you use the server. Codex files name it in `env_vars` when the key
  has the same name. Other outputs still leave it out, see the
  [table of outputs](../reference/language.md#mcpservers).
- In Codex agent files and in the OpenHands file, a `command` list is now
  `command` and `args`. Codex agent files write `headers` as `http_headers`,
  `env_http_headers` or `bearer_token_env_var`.
- Numbers and booleans in `env` are written as text. Before, most files left
  them out.
- A Claude agent gets the `timeout` of an inline server when it is 1000 or more.
- `timeoutMs` of a server is now `timeout` in `.mcp.json`, `.factory/mcp.json`
  and the Gemini CLI and Qwen Code files. It is `timeoutSeconds` for Antigravity
  and `timeout` in seconds for Roo Code. Claude Code gets no value below 1000.
  These files are replaced as a whole, so copy your own keys first. A file which
  the generated files manifest lists and you did not change is replaced without
  a question. For any other file with different content `prs compile` asks first,
  and without a terminal it needs `--force`.

Check the `tools` list of MCP servers. An MCP server without tools is now
written as disabled, or left out of the MCP file. Gemini CLI and Qwen Code files
have the tool lists as `includeTools` and `excludeTools` now, and Crush as
`enabled_tools` and `disabled_tools`. Files of other tools, such as Claude Code
and Cursor, no longer have a list which the tool does not read, and `PS4002`
names it. An empty `disabledTools` list is no longer written, and `disabled: false`
stays only in files of tools which have this key. Both change nothing for the
tool, but you can see them in the diff. Windsurf keeps `disabledTools`,
with `PS4002`, because its docs do not confirm it for `.windsurf/mcp_config.json`.
Cline, Goose and OpenHands document no project MCP file, so they give `PS4002`
too. See [MCP files](../reference/config.md).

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
`Cannot change protected property 'sealed' on skill "s"` when it removes a name from `sealed`.

Remove the property from the local skill, or give the local skill another name. The author of the
inherited skill can also remove the property from `sealed`.

With `sealed: true` a local skill also cannot add a property that can be sealed and that the inherited
skill does not have, such as `trigger`. A name in `sealed` which is a parameter needs a value before
another skill, an `@extend` or an `@override` changes such a property.

The same error stops an `@inherit` below a `@use` which changes a sealed property of the imported skill,
and a `SKILL.md` of your project which changes it or leaves it out. Before, the `SKILL.md` won there. The
error names the file which seals the property. Write the sealed value in the `SKILL.md`, remove that file
or give your skill another name.

A skill which only your own files seal works as before. Your `SKILL.md` still wins over `content` and
`sealed` in your own `.prs` file. Files in `node_modules`, and in a folder of your project with its own
`.git`, such as a submodule, are not your own.

A library which seals `allowedTools` in one file and adds a tool with a phase in another one is an error,
also when your `SKILL.md` lists that tool. Fix it in the library.

See [Sealed Properties](skill-overlays.md#sealed-properties).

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
as the name of a tool. See [Reference Negation](skill-overlays.md#reference-negation).

### Other Changes of Phases

`prs compile` stops when it would write the phases into the `SKILL.md` they were added to. This can happen
for a skill in `.agents/skills`, which is a source, when a target such as Codex writes its skills there
too. Move the whole skill folder to `.promptscript/skills/<name>`. When a target's `skillBaseDir` is
`.promptscript/skills`, change it too.

An inline `@use` in `@extend skills` is now composed in syntax before `1.5.0` too, in the file which
writes it. Before, its phases were missing or went into the skills of the inheriting file, or that file
failed with `File not found`. Look at the diff of the generated files.

An inline `@use` in the `@extend` of one skill, such as `@extend skills.review`, had no effect. Now its
phases go into that skill. Remove the `@use` if you do not want them.

`prs lock` now reads an inline `@use` in `@extend` and `@override` too. Run it once when a phase there
imports from a registry.

See [Which Skills Get the Phases](skill-composition.md#which-skills-get-the-phases).

## A Local `SKILL.md` Replaces the Imported One

When a `SKILL.md` of your project has the name of an imported or inherited skill, all its frontmatter
now comes from your file. Before, the output mixed the two files. For example with this import:

```yaml
# skills/review/SKILL.md, imported with @use
name: review
description: Shared review
inputs:
  scope: { type: string, description: What to review }
license: MIT
```

and this file of the project:

```yaml
# .promptscript/skills/review/SKILL.md
name: review
description: Our review
```

| Value         | Before          | Now                        |
| ------------- | --------------- | -------------------------- |
| `description` | `Shared review` | `Our review`               |
| `inputs`      | has `scope`     | no `inputs`, and a warning |
| `license`     | dropped         | dropped                    |

The warning names each input, output and allowed tool which only the imported file has:

```text
Skill 'review': .promptscript/skills/review/SKILL.md replaces skills/review/SKILL.md and does not have its inputs (scope). Add them to .promptscript/skills/review/SKILL.md to keep them.
```

Copy the values which you need to your file. An `@extend` which adds an input adds it to the inputs of
your file. An `@override skills.review.inputs` is an error when your file has no `inputs`. Write
`@extend skills.review { inputs: { ... } }` instead. A value which a `.prs`
file of your project writes stays. A local file without frontmatter replaces only the body. The
`references` and `scripts` of the imported skill stay when your file does not have them.

## Skill Parameters Also Fill the Frontmatter

The `params` of a skill file now fill its body and its frontmatter, also when you import the skill.
Before, a `{{name}}` in the `description` was often still in the generated file. Three things can change
in your project.

**A missing parameter is an error in more places.** A skill file which is not named `SKILL.md`, such as
`ext/review.md`, and an imported skill whose `content` a `.prs` file replaces were not checked before.
Now a required parameter without a value stops the compile:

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

See [Parameter Definitions](../reference/language.md#parameter-definitions).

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

See [How Resolution Works](local-skills.md#how-resolution-works).

## A Removed Reference Leaves the Output

When an `@extend` or an `@override` removes a path from the `references` of a skill folder, the file is
no longer copied, and the generated `SKILL.md` does not list it. Before, the file was still in the
output. The body is not changed, so check it for links to the file. To keep the file, do not remove
its path.

The 256 KB limit of a skill with phases now counts the body of its `SKILL.md` too. A larger skill
stops the compile with `Composed skill content exceeds size limit`. Move text into files which the
skill lists in `references`.

See [Removed Files](skill-overlays.md#removed-files).

## The `references` of a Skill Are Copied

The files in `references` of a skill in a `.prs` file were checked, but not copied. The same was true
for the files of a phase. Now they are copied to the skill folder of the output, like the files of a
`SKILL.md`. So `prs compile` writes new files. Commit them with the other output.

Mistakes which had no message before stop the compilation now:

- `Reference file not found: notes.md`: the file is not next to the `.prs` file which lists it. Correct
  the path, or remove it.
- `Skill "review" has two different files for the output path "notes.md"`: for example two phases have
  their own `./notes.md`. Rename one of them, or put it into another folder. A `SKILL.md` which replaces
  an imported one uses only its own files, so this is no error.
- `Skill "review" needs a file and a folder at the same output path`: for example `notes` and
  `notes/a.md`. Rename one of them.

See [Declaring References](building-skills.md#declaring-references).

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

## Statements in Registry Files Take Effect

The `@use`, `@inherit`, `@extend` and `@override` of a `.prs` file from a Git repository were ignored.
Now they work as in a local file. So the output can change, and an error in such a statement stops the
compilation. Fix the file in its repository.

When these files import other repositories and your project has a lockfile, `prs compile` stops with
`Remote dependency is not pinned by the lockfile`. Run `prs lock` once and commit the lockfile.

The registry cache has a new folder, so repositories are fetched once more. Without access to the
network, run `prs vendor sync` before you update. It needs a lockfile, so run `prs lock` first when you
have none.

This is also so in CI with a restored cache: the first run needs the network. GitHub Actions saves a
cache only once for each key, so change the key, or the new folder is not saved. See
[Cache Registry](ci.md#4-cache-registry) for the folders to cache.

A link in a registry folder which leads out of the folder is refused, also when the folder is no Git
checkout. When the folder lies inside your project, its links can lead to any file of the project. Copy
the linked file into the folder, or link the whole registry folder instead.

A registry address which starts with the name of a Git remote helper, such as
`http::https://host/owner/repo`, is refused. Write `https://host/owner/repo` instead.

See [Imports inside a Registry File](registry.md#imports-inside-a-registry-file).

## Skill Examples Which Grew Are Back to One Copy

With `markers: none`, 1.29.1 read its own `SKILL.md` in `.agents/skills` back, so each compile added
the examples of the skill again. The first compile after the upgrade replaces the copies at the end
of such a file with one, and writes the other copies of the skill the same way. Older copies stay,
and get no more, when you added your own text after them, or Prettier writes the description of an
example in another way, such as `*it*`.

When you changed an example in `.prs`, the old copies stay too, and the first compile adds the new
section once after them. Later compiles add nothing. Delete the old section by hand.

The file stays the source of the skill, as before. When an edit of a skill in `.prs` has no effect,
or a field such as `allowedTools` is missing in a skill file, save your own edits, delete the file
and compile once.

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

When you already have your own `CLAUDE.md`, `prs compile` asks before it overwrites it. In a
non-interactive run, such as CI, it stops with `Cannot overwrite files not generated by PromptScript`.

To keep the old output, set the version:

```yaml
targets:
  - grok:
      version: simple
```

See [Output Versions](../reference/formatters/grok.md#output-versions).

## Nine Targets Write `AGENTS.md`

These targets wrote their instructions into a file which the tool does not read. Now they write
`AGENTS.md`, in every version of the target:

| Target         | File up to 1.29               | File in 2.0 |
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

The tools never read the old files. `prs compile` removes them only when you had
`output.manifest: true` in 1.29 and did not edit them. Otherwise delete them by hand, but look into
each file first. Without a PromptScript marker you wrote it yourself. With a marker it can still have
your own edits, the marker stays when you change the text. `git log -p` shows them:

```bash
git status --short OPENCODE.md
git log -p -- OPENCODE.md
```

Move what is yours into a `.prs` file, and then delete the old file.

When you have an `AGENTS.md` which you wrote yourself, `prs compile` asks before it overwrites it. In
a non-interactive run, such as CI, it stops with
`Cannot overwrite files not generated by PromptScript`. Move your text into a `.prs` file, or give
the target another path. This also keeps the old file:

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

With `output.manifest: true` in 1.29 `prs compile` removes the old files which you did not edit.
Otherwise delete them by hand. Look into `.openclaw/skills` first: the folder can have skills which
you wrote yourself, own files next to a generated `SKILL.md`, and edits in it. Keep these. For another
folder set `skillBaseDir` of the target.

## Gemini Skills Are `SKILL.md`

The `gemini` target wrote skills as `skill.md`. Gemini CLI looks for `SKILL.md`, so on Linux it did
not find them. `prs compile` writes `SKILL.md` now. On a disk which ignores case, as on most Macs, it
renames the old file.

Git does not see such a rename on a Mac. `git status` shows nothing and the old name stays in the
repository. Rename each file for Git too:

```bash
git mv .gemini/skills/review/skill.md .gemini/skills/review/SKILL.md
```

On Linux both files are there then. With `output.manifest: true` in 1.29 `prs compile` removes a
`skill.md` which you did not edit. Otherwise compare the two files, move your own edits into the source
of the skill, and then delete `skill.md`.

## Shared `AGENTS.md` With a Fixed Winner

23 targets write the same `AGENTS.md` now, for example `codex`, `opencode`, `amp` and `pi`. You can
combine them without a warning. `prs compile --strict` stopped at two such targets, for example `codex`
with `aider` or `opencode`, and passes now. `amp`, `crush` and `gitlab-duo` lost the title
line for this.

`factory` and `grok` have a layout of their own, and two files can not have one path. Before, the last
target in the config won. Now the order does not matter:

1. The file of `factory`, `grok`, or `antigravity` with `version: agents-md` wins.
2. Then comes the shared file.
3. The file of `hermes`, or `cursor` with `version: agents-md`, has less content and comes last.

So with `factory` before `codex` you get the file of `factory` now. Only between two targets of the
same line the last one wins. `PS4001` names both targets, and `prs compile --strict` stops. This is new for `factory` or `grok` together with one of the nine targets.
To have both files, set `output` of one target. `grok` always writes `AGENTS.md`, so next to it set
`output` of the other target.

Codex reads only the first 32 KiB of `AGENTS.md`. `prs compile` still cuts the file of `codex` there.
Next to another target of the shared file the whole text is used now, in any order, and `PS4002` says
that Codex does not read all of it. Make the text shorter, or set `output` of `codex` to
`AGENTS.override.md`, which Codex reads first.

## More Files Carry a Marker

`.clinerules`, `.goosehints`, `.roorules`, `.cursorrules`, `.codex/agents/*.toml`,
`.gemini/commands/*.toml` and `.openhands/mcp_config.toml` had no marker. So `prs compile` refused
its own file as soon as the source changed. They carry a marker now.

A file of an earlier release is taken over while it holds what that release wrote for the same
source. Run `prs compile` right after you upgrade, before you edit your `.prs` files, and commit
the result. Where the file differs, `prs compile` stops and names it. Check the file, then run
`prs compile --force`.

When you remove an agent or a command, its marked TOML file is removed too.

JSON files have no place for a marker. PromptScript knows them from the manifest, see below.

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
changed since the last compile. An MCP file is also named when a server has `args`, because 1.29.1
did not write them. Run `prs compile` right after you upgrade, before you edit your sources. If it
still stops, check the named files and run `prs compile --force` once.

With several configs in one folder, compile every config once after the update.

To keep the old behavior, set `output.manifest: false`. With `output.markers: none` compile keeps the
manifest anyway.
