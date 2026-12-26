---
title: Upgrade 1.29 to 2.0
description: Breaking changes in PromptScript 2.0 which can stop a project which worked with 1.29, how to see if you are affected, and how to fix it.
---

# Upgrade 1.29 to 2.0

2.0 has a few breaking changes. They are all fixes, so most projects need no change in their files.

A version range such as `^1.29.0` and the Docker tag `1` stay on 1.x. They do not get 2.0 or later
fixes until you update them.

| Change                                                                                          | You are affected when                                                                                          |
| ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                       | a registry URL starts with `http://` and the registry needs a token                                            |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                       | your project has its own `@skills` block and imports a registry skill with `references`                        |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory)   | you keep skills, commands or agents in `.agents` or in your `universalDir`                                     |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)           | an `@extend` writes fields into a value which can only be text, such as `content` of a skill                   |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                               | your project has a skill or a `SKILL.md` with the name of an inherited or imported skill with `sealed`         |
| [A local `SKILL.md` replaces the imported one](#a-local-skillmd-replaces-the-imported-one)      | a `SKILL.md` of your project has the name of a skill which you import or inherit                               |
| [Skill parameters also fill the frontmatter](#skill-parameters-also-fill-the-frontmatter)       | a skill file has `params`, or a `.prs` file writes the `description` of an imported skill                      |
| [Phases go only into the skills of their block](#phases-go-only-into-the-skills-of-their-block) | an inline `@use` in `@skills` or `@extend skills` adds phases, or such a skill has a `SKILL.md`                |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)               | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                                |
| [Statements in registry files take effect](#statements-in-registry-files-take-effect)           | you import a `.prs` file from a Git repository and it has its own `@use`, `@inherit`, `@extend` or `@override` |
| [Grok writes the Claude files by default](#grok-writes-the-claude-files-by-default)             | you have the `grok` target without a `version`                                                                 |
| [More files carry a marker](#more-files-carry-a-marker)                                         | you compile for `cline`, `goose`, `roo`, `openhands` or the `legacy` version of `cursor`                       |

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

When a `.prs` file replaces the body of an imported skill from a parameterized file, a `{{name}}` in a
reference path of its `SKILL.md` now stays as it is written. Run `prs lock` once in such a project too.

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

`prs compile` stops when it would write the phases into the `SKILL.md` they were added to. This can happen
for a skill in `.agents/skills`, which is a source, when a target such as Codex writes its skills there
too. Move the whole skill folder to `.promptscript/skills/<name>`. When a target's `skillBaseDir` is
`.promptscript/skills`, change it too.

An inline `@use` in `@extend skills` is now composed in syntax before `1.5.0` too, in the file which
writes it. Before, its phases were missing or went into the skills of the inheriting file, or that file
failed with `File not found`. Look at the diff of the generated files.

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
network, run `prs vendor sync` before you update.

A link in a registry folder which leads out of the folder is refused, also when the folder is no Git
checkout. When the folder lies inside your project, its links can lead to any file of the project. Copy
the linked file into the folder, or link the whole registry folder instead.

A registry address which starts with the name of a Git remote helper, such as
`http::https://host/owner/repo`, is refused. Write `https://host/owner/repo` instead.

See [Imports inside a Registry File](registry.md#imports-inside-a-registry-file).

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

## More Files Carry a Marker

`.clinerules`, `.goosehints`, `.roorules`, `.cursorrules` and `.openhands/mcp_config.toml` had no
marker. So `prs compile` refused its own file as soon as the source changed. They carry a marker now.

A file of an earlier release is taken over while it holds exactly what compile writes now without
the marker and your `output.header`. Run `prs compile` right after you upgrade, before you edit your `.prs` files, and commit
the result. Where the file differs, `prs compile` stops and names it. Check the file, then run
`prs compile --force`.

JSON files have no place for a marker. Turn [`output.manifest`](../reference/config.md) on to keep
compiling over them.
