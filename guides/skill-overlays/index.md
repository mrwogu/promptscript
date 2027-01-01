# Skill Overlays Guide

Learn how to extend, customize, and govern skills across multiple registry layers using `@extend` with skill-aware merge semantics.

## Overview

In multi-layer architectures (company → product → BU → project), each layer may need to customize skills defined by a lower layer without replacing them entirely. Skill overlays allow higher layers to:

- **Replace** properties like `content` or `description`
- **Append** to `references` and `requires` lists
- **Merge** parameter and contract definitions
- **Negate** specific entries from lower layers
- **Seal** properties to prevent overrides

## Basic Overlay

Import a base skill and extend it:

```promptscript
@use @company/skills as base

@extend base.skills.code-review {
  description: "Code review with stricter security checks"
  content: """
    Enhanced review workflow for the security team.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODt+XUxWRwB6OABraChlDGUAI1aYIt8iDk9eDrKKBqa4ChYpAFpqGAA3CBhzXkCrXik4RmoINCwINhSQAGFmKV4Z+cXecxMcWSwtxg5qWRhGNy2sRx0cV-q4POCLHYnCwB1iIDiwQAoqwcBhWIxpGc5gsluZmNR6mAoBYVBiFD8Xm8Pl8OKQKHFwXl8iB8nR0Ng8IgQBVmGR4bURlBmlRaCAGEC+lgeLwAMpuNDkBYyOQEuxEUjkOzUDzKH4zCi8AByzCw9gw1D1zDAcrWzDeWhEuzYdDE-VYurEyIwUH1jHqGhgFN8QhEyziEFC4RZlQ5dUa3P+ENWcASImSwfSWVy0eCJAghAgrDC9zcXQKxTgIk8BvEyhWgJOMDCyAiAAUoBhEThmFApM8i-DxKWIgBdOIcItZ9Q1+uN5ut9t3Ls9kD9gu+GZFh7W1jluKTYMNpswFttmDPJf3CCPPasam03sMEHURz4BXRL00eggWYHuBn-CpWlAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Skills Found on Disk

An `@extend` in the entry file can also target a skill which no file declares, one that is only found in
`.promptscript/skills/` or in the [universal directory](https://getpromptscript.dev/reference/config/index.md#universaldir). Write
it as `@extend skills.<name>` or `@extend skills { <name>: { ... } }`, with or without a `@skills`
block. It applies as it does to a declared skill.
A fragment which shares the entry file's skill directories can extend a named skill from disk
when it leaves the body to `SKILL.md`. The entry file discovers any other skills on disk.
When there is no `skills` block at that point, from the file itself or from `@use` or `@inherit`,
a name which is nowhere is ignored with a "not found" warning.

With `markers: none`, a metadata extension can name an unedited generated copy whose original is
gone. Compile does not change that copy or its resources, and the other targets get the metadata.
An extension that changes the copy's body requires an explicit declaration of that skill. This
applies in either order, when the metadata comes from an imported fragment, and
on subsequent compiles while the recovered copy is unedited.

The `content` an `@extend` writes in a block replaces the body of `SKILL.md`, and so does the one an
`@override` writes. A text at the content path, `@extend skills.<name>.content`, appends to the text
the skill has, which is the body of `SKILL.md` or what an `@extend` or `@override` wrote before it.
Each of them works the same in the same file and through `@inherit` or `@use`. A `content` in the
declaration of a skill does not take the place of the body of `SKILL.md`. The files beside `SKILL.md`
stay. The frontmatter stays too, except the fields which a `.prs` file writes, see
[Fields in Both Files](https://getpromptscript.dev/features/skills/index.md#fields-in-both-files).

Keep these limits in mind:

- `@override skills.<name>.content` needs a `content` which is there already: a declared one, one
  an earlier `@extend` wrote, or the body of the `SKILL.md` which an inherited file read.
  `@override skills.<name> { ... }` and an `@override` of the whole block can write `content` for a
  skill which had none.
- When a file declares the skill again with its own `content`, what the layers below it appended
  or replaced is gone.
- `@extend skills.<name>.content { a: "b" }` replaces the body with an object. The skill then has no
  text, and `validate` reports PS049.
- Skill params such as `{{who}}` are not filled in appended text. From syntax `1.6.0`, `validate`
  reports them as PS045, except in code spans, fenced blocks and escaped `\{{`.
- `prs compile` stops with an error, also with `--force`, when it would write an appended text or the phases
  of an inline `@use` into the `SKILL.md` it was read from. A project with such a text, which was ignored before, must
  move the whole skill folder, with its resources, to `.promptscript/skills/<name>/`. When a target's
  `skillBaseDir` is `.promptscript/skills`, change it too.

## Resolution Order

When multiple `@use` and `@extend` declarations target the same skill, priority is determined by **declaration order** in the `.prs` file:

- `@use` declarations are processed top-to-bottom — later imports override earlier ones for block name conflicts
- `@extend` blocks are applied sequentially — later extends override earlier ones for replace-strategy properties, and append to earlier ones for append-strategy properties

```promptscript
@use @bu-retail/skills as retail
@use @bu-travel/skills as travel

# Applied in order: retail first, travel second
@extend retail.skills.code-review {
  description: "Retail review"
  references: ["retail-patterns.md"]
}

@extend travel.skills.code-review {
  description: "Travel review"         # wins (later replace)
  references: ["travel-patterns.md"]   # appended after retail
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODt+ACM3AFpqf2gAejgAa2goZQxlOpFoYtLyquqsNQA3GCgm1qh2sWVhjDGoItY+AEE0cghpa0NqKWow7oxoFQhaLDoFUfHZGBZPYqIOT14j6AoWtrgKFilamBGW3MvECVl4UjgjGoEDQWAgbBSIAASvUoK8AUC8sE6mAYHVWIx4GFkBE3lBqpgsBxqKxviRvCAALo+QqsR6EZ4yeaLD5Tdo-Zh-OqAmDA0HBCFQmFwhHhEAAFWuaOFmJAwXVGr45ggtN4AAooNg8eiHISAJRxHF4ziEuDEiLc8YU7DU2kUekRRnqvgYDacKQyDBganonpLAogfJ0dDYPCIECVGpkyZfKi0EAMe7PLA8XgAZTcGygWxkcgUODsRFI5Ds1A8ygrdQovAAcswsPYMNQO8wwOW7OJmIw3FoRDLWJcMC9WO2xOiMGjMIxmhoYBRikIRCC4hBQnLE-8wynpnAsfFEsk5eksrkQHESBBCDqwsM3DAWcU4CJPF3xMpxTogowPaIAAAqGoSODMFA+yyN+4i-p6cQcF+OrqCB4EYJB0GwV+U4IXsSEFMUdRftCjDjv+cTVHKmHYTBxqkcMEAUfCbJ3hGUYxrg+AHo6EyfCeab0EwbDZrmBZFiWsjyLYvBVtEtb1rwjZrq2s6YN2hh9nJg7DqO2BsZO06zqIdQLp2y6ruuvibgEO57hEfFKse7RnnACQiJeaSZDkZ4Pk+rAvnW77Eb4eE-nsVFgr8wG8CSYEQTAUEMdQcH4YhTLIfAcKsOh8URHRyU4caEUEQyzJhfwTHkZR25gjRhVJSlsE1Sx455PkkaMgwnDDI4+AKTWwkZiAYy0Gx+CpJGQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Result: `description` = `"Travel review"` (last replace wins), `references` includes both `retail-patterns.md` and `travel-patterns.md` (append accumulates).

**Rule of thumb:** put the highest-priority registry's `@extend` last in the file.

## Merge Strategies

When `@extend` targets a skill, each property follows a specific merge strategy:

| Strategy          | Properties                                                                                                                               | Behavior                                                                                                      |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Replace**       | `content`, `description`, `trigger`, `userInvocable`, `allowedTools`, `disableModelInvocation`, `context`, `agent`, `license`, `onlyFor` | Extension value wins outright. For a `!` item in `allowedTools` see [Reference Negation](#reference-negation) |
| **Append**        | `references`, `examples`, `requires`                                                                                                     | Extension entries added to base                                                                               |
| **Shallow merge** | `params`, `inputs`, `outputs`                                                                                                            | Extension keys added/overwritten                                                                              |

The text at the content path, `@extend skills.<name>.content`, appends to the content the skill has.
For a skill with a `SKILL.md`, that is its body, or the text an earlier layer replaced it with. See [Skills Found on Disk](#skills-found-on-disk).
`prs inspect` shows such a layer as `appended`.

### Replace Example

```promptscript
@extend base.skills.deploy {
  content: """
    New deployment workflow replacing the base.
  """
  allowedTools: ["Bash", "Read", "Write"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34iDk9eACMMOBgKOABraCg4CilyZkdeQKsdNjKsFJBYoZ7ggDkYc142qA6tLF5zZmp6sFmp6hgHRghWdQUcOyqaijjhvOCMKHXpABVmZmaw5AiAIWqcCLpwkAAlGAkXx+AHVqCYYBEALo+fIgfKQhicLDURz4Iikci1Gj0EAANxgtAgbHwqThQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The overlay's `content` and `allowedTools` completely replace the base values.

### Append Example

```promptscript
@extend base.skills.architecture-review {
  references: [
    "references/bu-architecture.md"
    "references/bu-modules.md"
  ]
  requires: ["security-scan"]
}
```

The overlay's `references` and `requires` are appended to the base lists (deduplicated).

A path in `references` is relative to the file with the `@extend`. When the base lists the same path and
the two files differ, compilation stops with an error. For a base skill in a `.prs` file you can replace
the file: remove the path and add it again, as in `references: ["!notes.md", "notes.md"]`.

An `@extend` with a path to the list does the same, also with [negation](#reference-negation):

```promptscript
@extend base.skills.architecture-review.references {
  - "references/bu-modules.md"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34iDk9eACMMOBgKOABraCg4CgxqRhwTGEYsN2oYAFp+gDcIGHMKfrAYftZGA0CrXgHwkCmZznm4AHoKtwGSZnE3WBaSbxAffJB8gF0GTixqR3wiUnJamnoQYZm4CDY+FSNyAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Below a property, such as `@extend base.skills.architecture-review.metadata { ... }` or
`@extend base.skills.architecture-review.inputs.log { ... }`, the names have no strategy of their own.
Lists and text blocks append, whatever their name, objects merge, and other values are replaced.
An object also replaces a text, unless the object is empty. A text which has fields already keeps its
text and gets the new fields.

### Shallow Merge Example

```promptscript
@extend base.skills.code-review {
  inputs: {
    severity: {
      description: "Minimum severity"
      type: enum
      options: [low, medium, high]
    }
  }
}
```

New input fields are added to the base. Existing fields with the same key are overwritten.

## Reference Negation

Use the `!` prefix to remove entries from a lower layer's append-strategy arrays:

```promptscript
@extend base.skills.code-review {
  references: [
    "!references/deprecated-patterns.md"
    "references/new-patterns.md"
  ]
  requires: [
    "!legacy-tool"
    "modern-tool"
  ]
}
```

`allowedTools` takes `!` too. When the list of an `@extend` has such an item, the list does not replace the
one of the skill: `["!Bash", "Read"]` removes `Bash`, adds `Read` and keeps the other tools. The name has to
be the same, so `"!Bash"` does not remove `Bash(git add:*)`. This works for the tools of a `SKILL.md` and of
phases too. A `!` item of an inherited or used file also takes the tool from your own
`SKILL.md`, because it takes a permission away. This is only so when that file declares or imports the
skill, a file with only the `@extend` does not do it. You get a warning, and an entry in your `@skills`,
such as `review: { allowedTools: ["Bash"] }`, adds the tool again. For `references` the rule is another one, see
[Removed Files](#removed-files).

### Path Matching

Negation uses normalized path matching — `"!./references/foo.md"` matches `"references/foo.md"`. Paths are compared after stripping `./`, resolving `../`, and collapsing `//`. A path to a parent folder stays another file: `"!../foo.md"` does not match `"foo.md"`.

### Removed Files

A removed path leaves the output too: the file is not copied. For an imported skill folder, the
`references` in the frontmatter of the generated `SKILL.md` do not list it. The same is true for a path
which an `@override` of `references` leaves out. A file which the skill also lists in `scripts` is still
copied. The body is not changed, so check it for links to the file.

When your project has its own `SKILL.md` for the skill, only a removal in the entry file holds for its
`references`. A file which you inherit or use cannot remove a file of your `SKILL.md`.

A file which an earlier compile wrote stays on the disk. When
[`output.manifest`](https://getpromptscript.dev/reference/config/index.md#output) was already on in that compile, the next compile
deletes it, unless it was edited.

### Unmatched Negations

If a negation doesn't match any base entry, a warning is logged during compilation:

```
Negation "!references/old.md" did not match any base entry — it may be stale.
```

This usually means the base skill was updated and the entry you're negating no longer exists. Remove the negation or update it to match the current base.

### Rules

- Negation only works in `@extend` blocks — using `!` in a base skill definition triggers validator warning PS028
- Only applies to append-strategy properties (`references`, `requires`)
- Multiple negations in the same array are supported

## Sealed Properties

The `sealed` property prevents higher layers from replacing specified skill properties:

```promptscript
@skills {
  deploy: {
    description: "Production deployment workflow"
    content: """
      Critical deployment procedure — do not modify.
    """
    sealed: ["content", "description"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq14pcmZHMOrg4Kk4RmoINCwINhSQAAVXcTdGHqM6qAatLF5zZmpSsCnzPJadNg52ftiQOPWAYU6exgwoWph6xxn7V0ZpN2o7QBQCWvlWZlmSZnEIMEcKPtwnsQUC4DAztIwsgIix2JwsBE6MC2h0uuNWBEALpxQoFED5LEMBHURz4IikcgwKi0EAMABuMFovVY+FSBKAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Boolean Shorthand

`sealed: true` seals all replace-strategy properties at once:

```promptscript
@skills {
  compliance-check: {
    description: "Compliance verification"
    content: """..."""
    sealed: true
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1maIgMVkYYAFpGHBhGUrDq4OCpOEZqCDQsCDYUkABhOvIGprsANxhhyEZscdY8vtr2TixJ2JAKE6PtvrgYDFhQhWo3GDjCgpB8gF0GfepHfCJSchgVFoIAYy1om3wqVeQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Enforcement

If an `@extend` block attempts to override a sealed property, compilation fails:

```
ResolveError: Cannot override sealed property 'content' on skill (sealed by base definition)
```

The same is true for a local `@skills` block which has a skill with the name of an inherited or
imported skill. It cannot change a sealed property. It also cannot write `sealed: false`, or a list
where the base has `sealed: true`. Two lists are joined, so a shorter list removes nothing:

```
ResolveError: Cannot change sealed property 'content' on skill "compliance-check"
```

The local skill can repeat a sealed value, change any other property and seal more properties. With
`sealed: true` it cannot add a property that can be sealed and that the inherited skill does not have,
such as `trigger`. A name in `sealed` which is a parameter needs a value before another skill, an
`@extend` or an `@override` changes such a property. An
`@inherit` below a `@use` is checked in the same way, because the inherited file wins there. That is for
an imported skill. The inherited file can change a skill which your own files seal.

A `SKILL.md` of your project, in `.promptscript/skills/<name>/` or in the universal directory, also
cannot change a property which an imported file seals. The error names that file:

```
ResolveError: Cannot change sealed property 'content' on skill "compliance-check". It is sealed in registry/@company/security.prs. Write the sealed value in this SKILL.md, or remove the file.
```

This is also so when the imported file seals the content of another file or of its own `SKILL.md`. A
sealed text is compared after its `params` are filled, and only a param which the sealed skill has can
fill it. Any other argument or default which changes the text is an error too. A folder of your project
with the same name in another case, such as `Compliance-Check`, is checked the same way, so it is an
error when it changes a sealed value. A `SKILL.md` which
uses such a param in its body and does not declare it is an error as well, because nothing fills it there.

Your project can change what it seals itself. A skill with `content` and `sealed` in your own `.prs`
file takes its content from your `SKILL.md`, without an error. The files of a registry, a repository or
another project are not your own. The same is true for files in `node_modules`, and for a folder of your
project with its own `.git`, such as a submodule.

A skill without `content` still takes it from the `SKILL.md`, with each property which the skill does not
have. The output has the frontmatter of the `SKILL.md`, so a sealed `allowedTools`, `context` or `agent`
must be there too.

A `SKILL.md` in `@skills/<name>/` of the registry is only a fallback. It is ignored when it would change a
property which an imported file seals. When the sealed content comes from a `SKILL.md` with `params`, a
later layer can still pass their values.

The phases of an [inline `@use`](https://getpromptscript.dev/guides/skill-composition/index.md) follow the same rule. They stop with this error
when the block names an inherited or imported skill that seals `content`, or seals `allowedTools` and a
phase changes its value. A skill which
seals its own values in the same file still gets the phases, also after the body of its `SKILL.md`. A block
above an `@inherit` can also add phases to a skill whose `content` only your own files seal, in syntax
`1.5.0` or later. In `1.4.0` this is an error. A phase which adds a tool to the sealed `allowedTools`
of an inherited or imported skill is an error in any syntax, also when your own file seals it, and your
`SKILL.md` cannot allow it. A skill which seals its own values in the same file gets the phase with its
tool.

### Rules

- Only **replace-strategy** properties can be sealed by name. With `sealed: true` a `SKILL.md` which takes the place of the skill also cannot add, change or remove another frontmatter key, such as `hooks` or `metadata`
- `sealed: true` is the only protection for `hooks` and `owner`. No [policy](https://getpromptscript.dev/guides/policy-engine/index.md#property-protection) reports a change of them
- `references`, `requires`, `scripts`, `params`, `inputs`, `outputs` and `examples` remain open even when `sealed: true`. A script can run commands
- The browser compiler, which the playground uses, compares only the fields written in `.prs` files for a seal, not the frontmatter of a `SKILL.md`
- One name can be written without a list, such as `sealed: "content"`, and a name can also be a `"""` text block
- Only the **base skill author** can set `sealed` — `@extend` and `@override` cannot add or modify it
- `sealed` is a hard error, not a warning — the overlay must remove the conflicting override
- Validator PS029 warns when `sealed` contains non-replace-strategy property names

## Multi-Layer Example

A 4-layer enterprise architecture:

```
Layer 1: @company     — organization-wide skill definitions
Layer 2: @product     — product-specific customizations
Layer 3: @bu          — business unit references and context
Layer 4: project      — local project overrides
```

### Layer 1: Company Base

```promptscript
# @company/skills/code-review.prs
@meta { id: "@company/code-review" syntax: "1.1.0" }

@skills {
  code-review: {
    description: "Standard code review"
    content: """
      Review code for quality, security, and maintainability.
    """
    references: ["references/company-standards.md"]
    requires: ["lint-check"]
    sealed: ["content"]
  }
}
```

### Layer 2: Product Overlay

```promptscript
# @product/skills/code-review.prs
@meta { id: "@product/code-review" syntax: "1.1.0" }

@use @company/skills/code-review as base

@extend base.skills.code-review {
  description: "Product-specific code review"
  references: ["references/product-patterns.md"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAjWYATAK6MsAejgBraFDiSWwmAFpqMAG4QYAdyq0AOq34kYWDL2C8IwxL0MhB1EeKnK1G7Xse84AT3YMQntHAEYKCIAGXwBfY2N+UTgYARYyDFZ-aTkoBSURTy0dXV4MOF4AI3KYBJMiDlZhKpqKWXk4Cg91Yr0rY15eFThGagg0LAg2UJAABRcxCVU4NBhGCEhGXg9eLxLHAd2YMBgNVkZ4e2RHDROzi8UhRaxVTCwOalZOkmFHAF1jLEQLE6OhsHhEE50pgsjkOgUVD1vPoaPQmGxGlgeLwAMqiNDkHTNODMXi4VJEUjkVLUURfXg4U4wCi8AByzCwvEw1E5zDAZMZQ2YjFEZiCkzYdDKTV4rA5ZSOGCgXIwjBkGAA5szEmYLP1WINbDN+NDMtl2nlFN09j4QIcAkEQg4QBEAGwUGJ2g28EgQQgQVj2LC02qseImOAWJoYajCCrAQ4eK6OWZQVUwHDMKAqah+KPCGO-EAA70cSMBjXJuZpi6Z7OnPOZAux-6AxIaSNjCRTekJ72qZ2p9N1nNHTsQbtsA5h4F-BicYP+fCUsiUVEgBiaU5wHv4MLAoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Layer 2 replaces `description` (allowed), appends to `references`, but **cannot** replace `content` (sealed by Layer 1).

### Layer 3: BU Overlay

```promptscript
# @bu/skills/code-review.prs
@meta { id: "@bu/code-review" syntax: "1.1.0" }

@use @product/skills/code-review as base

@extend base.skills.code-review {
  references: [
    "!references/product-patterns.md",
    "references/bu-architecture.md",
    "references/bu-modules.md"
  ]
  requires: ["security-scan"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAgCMArgHo4Aa2hQ4olgBMYAWmowAbhBgB3KrQA6rfiRhYMvYLwjzEvPSCFiFy1Ru13ecAJ7sMhG3YBGCiCABncAXwMDfmE4GAEaZnlhRixxKSgZOSTndU0tXgw4XkEimCjDIg5WeRKyiklpOAonFTztcwNeXlUwGFVWRngbZC7u2xAAQl7+ziHZROTUpUwsDmpWZpJ5Ozox7rsZgfnRESUMakYcCA5U4VUKbd39iaO5+FPhJRIk4VgtnYgMYAXTGqgAjsIIKo4CM7HFGPcbp4lHBGBhWHZQaxwiBwnR0Ng8Ih7IsUmlGplZK0XPldPQmGxqlgeLwAMrCNDkTS1ODMXi4eJEUjkeLUYSbXg4WYUXgAOWYWF4mGoSuYYAF0t48mYiOMPiwEDYdEKNV4rEVhR6MAwUGVGEYEgwAHMYBRosZTJ1WN0rP5SdRfql0k1soo2q4tHYxl4fH4JkEAGwUMJAn28EgQQgQVg2LDi8o46JwUw1C7yYrAMZOOEgAAKUAdMBwzCgimoHlL8nLWLGHBLOedtYbTZbbf6nYx3eogOxkUMMPzEFSRslVfTSgmI6GY-b1pL1GXhrY0ZxeOBDE4+c8+GFZEoNAZan6cFX+ACeKAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Layer 3 removes a Layer 2 reference via negation, adds BU-specific references, and appends a new requirement.

### Composed Result

```
description: "Product-specific code review"     ← Layer 2 (replaced)
content: (Layer 1 original — sealed)             ← Layer 1 (protected)
references:
  - references/company-standards.md              ← Layer 1
  - references/bu-architecture.md                ← Layer 3
  - references/bu-modules.md                     ← Layer 3
requires:
  - lint-check                                   ← Layer 1
  - security-scan                                ← Layer 3
```

## Debugging with `prs inspect`

Use `prs inspect` to see how layers compose a skill:

```bash
# Property-level view (default) — shows each property with source
prs inspect code-review

# Layer-level view — groups changes by source file
prs inspect code-review --layers

# JSON output for tooling
prs inspect code-review --format json
```

The property view shows each property's current value, merge strategy, and which file contributed it. The layer view shows what each `@extend` changed, using symbols: `+` added, `~` replaced, `-` negated.

An `@extend` with a path into a property, such as `@extend skills.code-review.inputs`, counts as a change of that property (`inputs`). Skill policies check it in the same way as `@extend skills.code-review { inputs: ... }`.

## Governance: Managing Multi-Layer Skills

When skills span multiple registry layers, structural changes in a base skill can break overlays
that depend on its content. PromptScript provides tooling to detect and prevent problems, but
organizational process is equally important.

### Preventing Breakage

**Seal critical properties.** If a base skill's `content` should never be replaced by overlays,
seal it:

```promptscript
@skills {
  code-review: {
    content: """
      Critical review workflow — protected from overrides.
    """
    sealed: ["content"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCWdk4sFJBYoZru3gBhahMIRgwoXibW9t5zZmpSsCgLXkAUAntXDkYOGVVmEkNmmGopqTgKOODhvLG4GDnpMOQI3o52CIBdOKFAogfL-Bj9aiOfBEUjkGBUWggBiXWgQNj4VKgoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

This ensures no `@extend` can silently replace the core instructions.

**Use references instead of inline content.** Rather than putting all context in `content`,
move supplementary information to `references` files. Overlays can then append, negate, or
replace individual reference files without touching the sealed content:

```promptscript
@skills {
  code-review: {
    content: """
      Core review workflow (sealed).
    """
    references: ["references/patterns.md", "references/standards.md"]
    sealed: ["content"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCWdk4sFJBYoZru3gBhZibeJtb23nMp0rAoC14ACjgYDFhxAEoKOODhvLGmsBgm1kZ4MOQI88vOG7gAekwsDmpWOAoSbxAdHCIEeVxerzgIk8GGo4l+-wiAF0jrJtrs7hFehx2Ei4oUCiB8oiGP1qI58ERSOQYFRaICQM1LnAIGx8KlCUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Detecting Problems After Base Updates

**Use `prs inspect` after updating a base registry.** When a base skill changes, run inspect
on each overlay skill to verify the layer composition still makes sense:

```bash
# After pulling a registry update
prs pull

# Check how the overlay composes with the updated base
prs inspect code-review --layers
```

Look for:

- Properties that were previously from the base but are now missing
- Reference files that may no longer match the base skill's context
- Unexpected changes in the layer count

**Use `prs diff` to see compilation changes.** After pulling updates, compare the compiled
output against the previous version:

```bash
prs diff --target claude
```

This shows exactly what changed in the final output, making it easy to spot when a base
update broke an overlay.

### Organizational Best Practices

**Version your registry skills.** Use a `version` field in skill descriptions to communicate
breaking changes:

```promptscript
@skills {
  code-review: {
    description: "Code review v2.0 — restructured workflow"
    content: """..."""
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCpOEZqCDQsCDYUkABhOrsm1vbeZoAmHN5AFAJeJrgsajdGLDcmmXNmalKwKAs87tr2Tiwx2JAKJ4fL3kKCkHyAXQZb6kd8ERSOQYFRaCAGM0YLQRqx8KlPkA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

When you make breaking changes (removing sections, restructuring content, changing property
types), bump the version in the description and communicate via your team's changelog.

**Maintain a registry changelog.** Keep a `CHANGELOG.md` at the root of each registry
documenting skill changes:

```markdown
# @company Registry Changelog

## 2026-04-01 — v2.0.0

### Breaking

- code-review: removed "## Legacy Patterns" section
- code-review: restructured workflow into 3 phases (was 5)

### Added

- code-review: sealed content property
- deploy: new skill for deployment workflows
```

**Coordinate between layers.** When Layer 2 maintains a skill that Layer 3 extends:

1. Layer 2 communicates planned breaking changes before deploying
2. Layer 3 runs `prs inspect --layers` to verify compatibility
3. Both layers use `prs diff` in CI to detect unexpected changes

**Test overlays in CI.** Add a CI step that compiles the overlay project and verifies
the output is valid:

```yaml
# .github/workflows/validate-overlay.yml
- run: prs validate --strict
- run: prs compile --dry-run
- run: prs inspect code-review --format json | jq '.sealed'
```

### When Things Break

If an overlay becomes incompatible after a base update:

1. **Run `prs inspect skill-name --layers`** to see the current layer composition
2. **Check sealed properties** — if the base added `sealed` to a property your overlay
   was overriding, you'll get a compilation error with a clear message
3. **Check references** — use negation (`!path`) to remove references that no longer
   apply, and add new ones that match the updated base
4. **Review the base changelog** — look for breaking changes that affect your overlay
5. **Consider using `sealed`** in your overlay to protect properties from further changes
   by downstream layers

### Overlay Consistency Warnings

The resolver emits warnings during compilation when an overlay becomes structurally
inconsistent with its base. These warnings help detect drift after a Layer 2 update.
They are always shown — no `--verbose` flag required.

**Orphaned extend** — `@extend` targets a block that doesn't exist:

```
@extend target "base.skills.code-review" not found — overlay will be ignored.
If the base skill was removed or renamed, update or remove this @extend block.
```

This means the overlay is silently dropped. Either update the path or remove the `@extend`.

**Stale skill target** — `@extend` creates a new skill in `@skills` that the base doesn't
define:

```
@extend creates new skill "deploy-prod" — base does not define it.
If this was an overlay targeting an existing skill, verify the base still defines "deploy-prod".
```

This usually means the base renamed or removed the skill. The overlay accidentally creates
a new skill rather than extending an existing one.

**Negation orphan** — see [Unmatched Negations](#unmatched-negations) above.

## Validation Rules

| Rule  | Name                   | Description                                                             |
| ----- | ---------------------- | ----------------------------------------------------------------------- |
| PS025 | valid-skill-references | Reference paths must use allowed extensions and exist on disk           |
| PS026 | safe-reference-content | Reference files must not contain PRS directives (prompt injection risk) |
| PS028 | valid-append-negation  | `!` prefix is only effective in `@extend` blocks                        |
| PS029 | valid-sealed-property  | Sealed property names must be replace-strategy properties               |

> **Note:** The overlay consistency warnings above are emitted by the resolver, not the
> validator. `prs compile` and `prs validate` show them, and `prs validate --strict` does
> not fail because of them.