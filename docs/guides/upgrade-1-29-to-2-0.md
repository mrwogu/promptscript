---
title: Upgrade 1.29 to 2.0
description: Breaking changes in PromptScript 2.0 which can stop a project which worked with 1.29, how to see if you are affected, and how to fix it.
---

# Upgrade 1.29 to 2.0

2.0 has a few breaking changes. They are all fixes, so most projects need no change in their files.

A version range such as `^1.29.0` and the Docker tag `1` stay on 1.x. They do not get 2.0 or later
fixes until you update them.

| Change                                                                                                    | You are affected when                                                                          |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [Registry tokens go only over https](#registry-tokens-go-only-over-https)                                 | a registry URL starts with `http://` and the registry needs a token                            |
| [Some lockfiles need `prs lock` once](#some-lockfiles-need-prs-lock-once)                                 | your project has its own `@skills` block and imports a registry skill with `references`        |
| [`prs validate` checks the universal directory](#prs-validate-checks-the-universal-directory)             | you keep skills, commands or agents in `.agents` or in your `universalDir`                     |
| [Fields in a text-only value are an error](#fields-in-a-text-only-value-are-an-error)                     | an `@extend` writes fields into a value which can only be text, such as `content` of a skill   |
| [A seal holds for a local skill](#a-seal-holds-for-a-local-skill)                                         | your `@skills` block has a skill with the name of an inherited or imported skill with `sealed` |
| [Import paths are checked more strictly](#import-paths-are-checked-more-strictly)                         | an import has a version behind a `/`, or your files use syntax `1.6.0` or later                |
| [`targetPattern` protects skills](#targetpattern-protects-skills)                                         | a `property-protection` policy has a `targetPattern`                                           |
| [Policies know a registry file by its registry name](#policies-know-a-registry-file-by-its-registry-name) | you have a `layer-boundary`, `property-protection` or `registry-allowlist` policy              |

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

## `targetPattern` Protects Skills

A `property-protection` policy with a `targetPattern` reported nothing for most projects: it looked
only at the phases of a composed skill, and compared only the start of the path. Now `prs validate`
and `prs check` report a change of a protected property of each skill which a matching file defines.

```yaml
policies:
  - name: core-immutability
    kind: property-protection
    severity: error
    properties: ['content']
    targetPattern: '@core/*'
```

With `@extend skills.review { content: "..." }` in `@team/overlay.prs`, on a skill which
`@core/skills.prs` defines:

- before: no finding;
- after: `Skill 'review' has a protected property 'content' that was overridden by ...`.

Move the change into a file which matches the pattern, remove it, or narrow the pattern, for example
to `@core/security/*`. The whole path after `@name` now counts: see
[Property Protection](policy-engine.md#property-protection).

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
- A `targetPattern` which starts with `!` is now an error. List what to protect, such as `{a,b}/*`.

See [How Policies Know a Registry File](policy-engine.md#how-policies-know-a-registry-file).
