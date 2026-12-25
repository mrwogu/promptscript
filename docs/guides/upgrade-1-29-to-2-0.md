---
title: Upgrade 1.29 to 2.0
description: Breaking changes in PromptScript 2.0 which can stop a project which worked with 1.29, how to see if you are affected, and how to fix it.
---

# Upgrade 1.29 to 2.0

2.0 has a few breaking changes. They are all fixes, so most projects need no change in their files.

A version range such as `^1.29.0` and the Docker tag `1` stay on 1.x. They do not get 2.0 or later
fixes until you update them.

| Change                                                                                        | You are affected when                                                                          |
| --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                     | a registry URL starts with `http://` and the registry needs a token                            |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                     | your project has its own `@skills` block and imports a registry skill with `references`        |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory) | you keep skills, commands or agents in `.agents` or in your `universalDir`                     |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)         | an `@extend` writes fields into a value which can only be text, such as `content` of a skill   |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                             | your `@skills` block has a skill with the name of an inherited or imported skill with `sealed` |
| [Fields of a `.prs` file win over `SKILL.md`](#fields-of-a-prs-file-win-over-skillmd)         | a `.prs` file sets fields such as `allowedTools` for a skill which has its own `SKILL.md`      |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)             | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                |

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

See [Sealed Properties](skill-overlays.md#sealed-properties).

## Factory Skills Have No `argument-hint`

A skill with `argumentHint` got `argument-hint` in `.factory/skills/<name>/SKILL.md`. Factory has this
field only for custom slash commands, so the skill file does not have it any more. The next
`prs compile` removes the line. Commands in `.factory/commands` keep it, and so do the skills for
Claude Code and GitHub Copilot.

## Factory Skills Keep More Fields of `SKILL.md`

The fields `enabled`, `license`, `compatibility`, `version` and `metadata` of a `SKILL.md` were left out
of the skill for Factory. Now they are written, as the Factory docs list them. The next `prs compile` adds
the lines. A skill with `enabled: false` in its `SKILL.md` is now turned off in Factory too. A
`compatibility` with a list is still left out, because Factory documents one text. A `version: 1.0` is
written as `"1.0"`, and an `enabled` which is not `true` or `false` is left out.

## Phases Go Only into the Skills of Their Block

The phases of an inline `@use` in `@skills` also went into the inherited and imported skills, when the
`@inherit` or `@use` was above the block, and in syntax before `1.5.0` always. Now they go only into the
skills that the same block names.

To keep the phases in an inherited skill, name it in the block, for example `review: {}`. To name a skill
from a top-level `@use`, the file needs syntax `1.5.0` or later and the `@use` above the block. When the
block names no skill, the compiler warns that the inline `@use` has no effect.

The phases of a skill with a `SKILL.md` were lost, because the body of the file replaced them. Now they
follow the body. The tools of the phases are in `allowed-tools` of the output too, after the ones of the
file.

`prs compile` stops when it would write the phases into the `SKILL.md` they were added to. This can happen
for a skill in `.agents/skills`, which is a source, when a target such as Codex writes its skills there
too. Move the whole skill folder to `.promptscript/skills/<name>`.

An inline `@use` in `@extend skills` is now composed in syntax before `1.5.0` too, in the file which
writes it. Before, its phases were missing or went into the skills of the inheriting file, or that file
failed with `File not found`. Look at the diff of the generated files.

An inline `@use` in the `@extend` of one skill, such as `@extend skills.review`, had no effect. Now its
phases go into that skill. Remove the `@use` if you do not want them.

`prs lock` now reads an inline `@use` in `@extend` and `@override` too. Run it once when a phase there
imports from a registry.

See [Which Skills Get the Phases](skill-composition.md#which-skills-get-the-phases).

## Fields of a `.prs` File Win over `SKILL.md`

A `.prs` file can set the fields of a skill which has its own `SKILL.md`. Only `description`, `inputs`,
`outputs` and, for Claude Code and Grok Build, `model` reached the generated skill. The other fields
were dropped, and nothing was printed about it. Now every field of the `.prs` file is written:
`allowedTools`, `userInvocable`, `disableModelInvocation`, `argumentHint`, `context`, `agent`, `license`,
`compatibility` and `metadata` too. Factory still gets only
[the fields it supports](../features/skills.md#fields-in-both-files).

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

To keep the output of 1.29, remove the field from the `.prs` file. To keep the new output without the
warning, remove it from the `SKILL.md` or write the same value. Look for fields without a warning too:
a field which the `SKILL.md` does not have is added.

A `SKILL.md` with `allowed-tools` now has them in the output for Factory too.

`allowedTools` of a skill can now be one text too, such as `"Read, Grep"`. Before, it was ignored.

When both files have `references`, the ones of the `.prs` file were ignored. Now they are checked too, so
`prs validate` reports one with a file type which is not allowed. When such a `.prs` file comes from a
registry, run `prs lock` once.

See [Fields in Both Files](../features/skills.md#fields-in-both-files).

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
