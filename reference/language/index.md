# Language Reference

Complete specification of the PromptScript language.

## Choose a Topic

| Goal                                       | Reference                                                        |
| ------------------------------------------ | ---------------------------------------------------------------- |
| Understand a complete `.prs` file          | [File Anatomy](https://getpromptscript.dev/reference/language/file-anatomy/index.md)                         |
| Choose valid block body shapes             | [Values and Block Bodies](https://getpromptscript.dev/reference/language/values-and-block-bodies/index.md)   |
| Predict inheritance and import results     | [Composition and Precedence](https://getpromptscript.dev/reference/language/composition/index.md)            |
| Understand declaration order               | [Execution Order](https://getpromptscript.dev/reference/language/execution-order/index.md)                   |
| Choose `@extend`, `field!`, or `@override` | [Merge and Replacement](https://getpromptscript.dev/reference/language/merge-and-replacement/index.md)       |
| Customize generated headings               | [Section Headers](https://getpromptscript.dev/reference/language/section-headers/index.md)                   |
| Upgrade syntax and resolve diagnostics     | [Versions and Diagnostics](https://getpromptscript.dev/reference/language/versions-and-diagnostics/index.md) |

Use this page as the complete block and grammar catalog. Task-oriented pages
above explain decisions and show resolved results step by step.

## File Structure

Files are UTF-8. A byte order mark at the start is ignored.

A PromptScript file (`.prs`) consists of:

```promptscript
# Comments start with #

@meta { ... }           # Required: Metadata
@inherit @path          # Optional: Inheritance
@use @path [as alias]   # Optional: Imports

@identity { ... }       # Content blocks
@context { ... }
@standards { ... }
@restrictions { ... }
@shortcuts { ... }
@params { ... }
@guards { ... }
@skills { ... }
@agents { ... }
@workflows { ... }
@hooks { ... }
@mcpServers { ... }
@plugins { ... }
@knowledge { ... }
@examples { ... }
@local { ... }
@extend path { ... }    # Block modifications
@override path { ... }  # Atomic replacement of an existing target
```

Aliased imports qualify imported agents so repeated local names remain distinct:

```promptscript
@use ./frontend-team as frontend
@use ./backend-team as backend
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODsKAHpVNg5PAFoOUjFlavZOb19S8oqAIwxGAGt2hpgmjGU+wfaQfLp0bDxEcFc2+saSKloQBhZVrB5eAGU3NHIIaVl5W14iUnI7ag9lHBhqGApeADlmLHsMal+zDAChevHEzEYbi0IiwEDYdDEnl4rB+Yl4bwwUD+gw072KQhEvECVhCKWWNWG6zywTgCREyXCIHSWVyIDiJAghAgrDCWEeMB8hV8cBEnn+4mUxOCLCkYWQEQAClB+jAcMwoFJqLJReJxREALpxDgi7nqOWK5WMVXqzXajBi6jeECGgrFN4i6gQRiwtiSuJ1RlKlVqjWvdHwPlen2sPL5GZzECYXD4SZDNajDY0ehMClcJZ8Y6nKDnGRyEF2W7RB5PXgvN4fb6-TAAwzA67gyHQ7Bw1gI+0yFG-UQYrGYHHqPG+AkBOIQUKM1OUjPU+KJBlpTI5Fccrk8hT8wXFEX98V+kkymDmkBBq0h23Hh1Ol3BY2w1hm3jy6+W62hrUP3VHQNQ9fHdSNvR7M9ggDC1gxtMMwM9CC2FjGZ9QYTg+UcfBK3uTZswAN1eOAe3wVIZiAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

An imported `reviewer` becomes `frontend.reviewer` or `backend.reviewer`. Unique unaliased names
remain unchanged. Conflicting unaliased definitions produce a source-aware diagnostic instead of
silently overwriting an agent. Native output maps dots to hyphens, for example
`frontend.reviewer` becomes `frontend-reviewer`.

Namespaces can be nested through aliased imports:

```promptscript
# team.prs
@use ./inner-team as inner

# project.prs
@use ./team as frontend
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz4OUipaH343ODsKAHoIVlYYagBaUpIxZUbm6iLWPhpmACsYRixyuErq2rqOrpVXdk5xEHy6dGw8RBAelvaYMpp6JjYOLh2+AGU3NHIIaVl5W14iUnI7ag9lHBaYCl4ADlmFh7BhqKDmGAFL9eOJmIw3FoRFgIGw6GJPLxWCCxLxqIcoGDGABrDT-SpCES8QJWEIpXZNfYdPLBOAJETJcIgdJZXIgOIkCCERphLBfGA+Qq+OAiTzg8TKWnBFhSMLICIABSgGEYMBwzCgUmosjl4gVEQAunEOLLGup1VqdXqDUaWqaMPLqN4QNaCpUCbLqBBxmjWEq4q1udrdfrDcb8fBxSHUWw8vk1hsQJhcPgOpMQAwWMsLiBrrd7o85DC7G9op9vrxfgSAcDQZgIYZoS94YjkdgwxjPTIcaDRASMETMKTyRRKf4aXEIKFuSyBXT2YkuWlMjlWbwhSLWGKJVLKrLhwqI3TVTBHSAYy74+6L16fX7grbUawHbwNQ-nTjN0TVfc1vStM9fEDZNQzYa9gijJ1Y1dBNoODWDWHTNZLQYThxUcfA6w+AsGAANxaOAw3wVI1iAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The inner team's `reviewer` resolves to `frontend.inner.reviewer`. Agent references are rewritten
with the same qualified name, including `agent` fields and `handoffs` entries, so references do not
retain the source-local `reviewer` name.

Syntax `1.5.0` resolves top-level declarations in source order. Put `@meta`
first, then imports, local blocks, and modifications in the order they should
apply. See [Execution Order](https://getpromptscript.dev/reference/language/execution-order/index.md).
Contextual `@header` entries live inside supported owner blocks, not at the
top level.

## @meta Block (Required)

Every PromptScript file must have a `@meta` block defining metadata:

```promptscript
@meta {
  id: "project-id"           # Required: Unique identifier
  syntax: "1.0.0"            # Required: PromptScript syntax version (semver)

  # Optional fields
  org: "Company Name"
  team: "Frontend"
  tags: [frontend, react, typescript]
}
```

| Field         | Required | Description                              |
| ------------- | -------- | ---------------------------------------- |
| `id`          | Yes      | Unique identifier (string)               |
| `syntax`      | Yes      | PromptScript syntax version (semver)     |
| `org`         | No       | Organization name                        |
| `team`        | No       | Team name                                |
| `tags`        | No       | Array of tags                            |
| `description` | No       | Description, used by `agentsFrontmatter` |
| `params`      | No       | Parameter definitions for templates      |

### Parameter Definitions

The `params` field defines parameters for parameterized inheritance:

```promptscript
@meta {
  id: "@stacks/typescript-lib"
  syntax: "1.0.0"
  params: {
    # Required string parameter
    projectName: string

    # Optional with default value
    runtime: string = "node18"

    # Optional parameter (no default, can be undefined)
    debug?: boolean

    # Enum parameter with constrained values
    testFramework: enum("vitest", "jest", "mocha") = "vitest"

    # Number parameter
    port: number = 3000
  }
}
```

**Parameter Types:**

| Type      | Syntax                 | Values                |
| --------- | ---------------------- | --------------------- |
| `string`  | `name: string`         | Any text              |
| `number`  | `count: number`        | Integers and floats   |
| `boolean` | `enabled: boolean`     | `true` or `false`     |
| `enum`    | `mode: enum("a", "b")` | One of listed options |

Any other type in `params`, such as `range` or an object, is an error. A plain
value such as `x: "s"` is an error too. Write each name once, without quotes, and
do not use a reserved word such as `string` as a name.

**Parameter Modifiers:**

| Pattern                    | Meaning                     |
| -------------------------- | --------------------------- |
| `name: string`             | Required, must be provided  |
| `name?: string`            | Optional, can be omitted    |
| `name: string = "default"` | Optional with default value |

A field of `@meta`, also one in a nested object, takes no `?`, no `!` and no default.
That is an error. For `params`, write them on a parameter.

Only the `params` field of `@meta` declares parameters. In any other place
`{ name: string }` is an ordinary object whose values are type names, at any depth.

A type name is not an argument. In the `params` of a skill in `@skills`,
`language: string` and `language: string = "go"` pass no value, so the default in
`SKILL.md` applies. Write `language: "go"` to pass a value.

A required skill parameter which gets no value is an error which names the skill
and the parameter. Give the value in `@skills` or with `@extend`, or add a
`default` in `SKILL.md`. `required: false` is not read. This also applies to an
imported or composed skill file with any name, including one from a third party,
and to a skill with its own `content`. The `SKILL.md` of a local skill replaces
that content. To keep it, remove or rename the `SKILL.md`. When an imported file
seals `content` of the skill, such a `SKILL.md` is an error. The `content` of an
imported skill stays, also when the registry has a skill with the same name, with
[one exception](https://getpromptscript.dev/guides/local-skills/index.md#how-resolution-works).
A composed file gets its values from itself and from the arguments of its
`@use`.

When a parameterized file declares or imports a skill, its parameters go into the parts of the
`SKILL.md` like this. The same is true for a phase file, which is composed with an inline `@use`:

- **Body:** only the parameters which the `SKILL.md` declares are filled. Any other `{{name}}` stays as
  it is written, for example in a Vue or Handlebars example. To use a value of the parameterized file,
  declare the parameter in the `SKILL.md` and pass it with `params: { name: {{name}} }`.
- **Frontmatter:** the parameters of the `SKILL.md` and the ones of the parameterized file are filled.
  A `{{name}}` which none of them has stays as it is written.
- **Resource files**, for example in `references/`: nothing is filled.

The body of a skill file with another name, and the resource files of an imported skill whose body a
`.prs` file replaces, also take the parameters of the parameterized file.

These rules are not for text of a `.prs` file, also when it sets a value or an
argument of such a skill. There an unknown `{{name}}` is an error. The keys
`__fileValues` and `__boundNames` are reserved for the resolver, also as names of
skill parameters.
A `{{name}}` in the `params` of a skill takes the value of the
parameter `name` of a parameterized file.

## Syntax Versions

The `syntax` field in `@meta` declares which version of the PromptScript language the file uses. Versions follow semver.

### Known Versions

| Version | Status  | Blocks and features                                                                                                                                            |
| ------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `1.0.0` | Stable  | `@identity`, `@context`, `@standards`, `@restrictions`, `@knowledge`, `@shortcuts`, `@commands`, `@guards`, `@params`, `@skills`, `@local`                     |
| `1.1.0` | Stable  | All 1.0.0 blocks + `@agents`, `@workflows`, and the `@prompts` block name                                                                                      |
| `1.2.0` | Stable  | All 1.1.0 blocks + `@examples`                                                                                                                                 |
| `1.3.0` | Stable  | All 1.2.0 features + regular block field replacement in `@extend`                                                                                              |
| `1.4.0` | Stable  | All 1.3.0 features + `@hooks`, `@mcpServers`, `@plugins`                                                                                                       |
| `1.5.0` | Stable  | All 1.4.0 features + `@header` section titles, `@override` replacement, declaration order, unquoted `${VAR}` values                                            |
| `1.6.0` | Current | All 1.5.0 features + validated `@prompts` entries with typed inputs and runtime slots; coding agent targets skip them, `bundle` and `prompt-text` compile them |
| `1.7.0` | Opt-in  | All 1.6.0 features + [long text fences](#text-that-holds-triple-quotes) for text that holds `"""`                                                              |
| `1.8.0` | Opt-in  | All 1.7.0 features + [`onlyFor`](#entries-for-some-targets) lists                                                                                              |

:::note[Block Availability]
`@workflows` emits workflow files such as `.claude/workflows/<name>.md`.
`@prompts` entries require syntax `1.6.0`. `@hooks`, `@mcpServers`, and `@plugins` require syntax `1.4.0`.
:::

### Block Version Requirements

| Block         | Minimum Syntax Version     |
| ------------- | -------------------------- |
| `@agents`     | `1.1.0`                    |
| `@workflows`  | `1.1.0`                    |
| `@prompts`    | `1.1.0` (entries: `1.6.0`) |
| `@examples`   | `1.2.0`                    |
| `@hooks`      | `1.4.0`                    |
| `@mcpServers` | `1.4.0`                    |
| `@plugins`    | `1.4.0`                    |

All other built-in blocks are available from `1.0.0`.
Regular block field replacement with `field!: value` requires syntax `1.3.0`. Generated section title overrides with `@header`, atomic target replacement with `@override`, and unquoted `${VAR}` values require syntax `1.5.0`. [Long text fences](#text-that-holds-triple-quotes) require syntax `1.7.0`.

### Validation (PS018, PS019)

The validator enforces syntax version compatibility:

- **PS018 (`syntax-version-compat`)**: warns when the resolved program uses blocks or syntax features that require a higher version than declared in `@meta`. This includes requirements inherited, imported, or included through skill composition.
- **PS019 (`unknown-block-name`)**: warns when a block name is not a known PromptScript type, and suggests the closest match for typos.

### Upgrading

To automatically update the `syntax` field to the required version for the resolved syntax you use:

```bash
prs validate --fix          # Fix syntax versions in .prs files
prs upgrade                 # Upgrade all .prs files to the latest syntax version
```

`prs validate --fix` rewrites the `syntax: "..."` line in each `@meta` block to the minimum version required by resolved blocks and syntax features. It follows inheritance, imports, and skill composition. It skips a file without a `syntax` field. It also leaves a file as it is, with a warning, when the new version would change how its quote fences are read. If you meant a long fence, declare syntax `1.7.0` by hand and do not run `prs fmt` before, because it writes the old reading. Otherwise run `prs fmt` on that file, then fix it again.

`prs upgrade` upgrades all files to the current syntax version, `1.6.0`, regardless of what blocks they use. `1.7.0` and `1.8.0` are opt-in: declare them yourself in files that use a long text fence or `onlyFor`. `prs validate --fix` raises a file with `onlyFor` to `1.8.0`, and from then on its lists count. It cannot do it for a file without `syntax`, and it does not raise a file to `1.7.0` that is also valid with only `"""` blocks.

## @inherit Declaration

Single inheritance from another PromptScript file:

```promptscript
# From registry namespace
@inherit @company/frontend-team

# Relative path
@inherit ./parent

# With version constraint
@inherit @company/frontend-team@1.0.0

# With parameters (see Parameterized Inheritance below)
@inherit @stacks/react-app(projectName: "my-app", port: 3000)
```

:::note[Single Inheritance]
Each file can only have one `@inherit` declaration. Use `@use` for composition.
:::

## @use Declaration

Import and merge fragments for composition (like mixins):

```promptscript
# Import from registry - blocks are merged into current file
@use @core/guards/compliance

# Import with alias - blocks merged AND available for @extend
@use @core/guards/security as sec

# Import relative
@use ./fragments/logging

# Multiple imports - all merged in order
@use @core/standards/typescript
@use @core/restrictions/security
@use ./local-config

# With parameters (see Parameterized Inheritance below)
@use ./fragments/testing(framework: "vitest", coverage: 90) as testing
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz4ASTJmaiwVVxJeahh1JSxqR14AWl4AIyhmRgBrZQx63iFqdWlrLHlGN2p67UgY3zc4O34WeoB6dTch8ThN3XIIDFZGGCLWUvLK3nMTHDEoE+UO7t6BkZgxiYBBADkACJiABuGGgGG6djAFQERA4nh8-BWaw2MG2u2o+02qxm1BMrQwylxl2uaAqVXqUGwEBBF2Wq14FE2qg0WlMmx66karHUpN4AFk3FAsBByHYIDdTO0nlAvj8ZBArBUpNQkSiBGicSJPHsDlhHGh4Ix8WgsOrGesKuj6nBmhBGKK2AdcbMCRa7MyeowMFA2ixWJA+axirwAOoPexDUjCb7KAAUqzsAAVo0IOPiAF4TEqsHDfEync5dGA9cwASg9TJZak0nA5HDtSvU8dZQnMFT6KRAIJM8HNIDoOmYdNrMDCAE5suWxMpG6LeSB8nR0Ng8IgQFatjs9YdmNETmcYFRaIOmGwEVgeLwAMpuNDHCZyBT53hEUjiuoeZT5+oUXj-MwVSYLczBgC+djiL0bjsjSbBDqcMisEBYh1DAvpRv0GjHki6YBHEEChOEm5ajuWIHEczxFhcIBxHACQiMkxHpFkuS0VYIwQIQSphM0bj0oUvh2oheq8IEHEsFIYTIBEybUucODMFAqqyDq4h7BEAC6cTzs20myfJMCKcp3yqSJWJaT4gn8La9qOhAzpiXEHQGRgClKSptn4vZbB5PkS4riAmC4PgW7omR2KuviBonvQ57sPW153g+zxPvIthvlEn7UN+vC-seAEoSBVRgRBvBQTMsFOqwCGeLwyFVKI9QYZgWHjBQuH+E5HGEd2YUYruUXuuxwT0YkTFpJkOR5MEJBcTxCg5QJSLCbq5HdcEknjrwMkgHJblGR5pmrepFkgNpHG6by+l7YZxkqSdGnnVZSJeQ61XKOJwQubdB33aZb0+SG7H+cuq4hRurJ1uwBxcjy6ixWeAaXkl96PjIz4Ze+0R2DlrA-t8BWAcBQwleBGUVTB9ZwTVYh1Q1qHNXKrV9NhHW+HhG0hN2UPsrDzDcs2M3xON3YsdNI2cdxrC8UtL1CWpolfcOUk7a57kmdQZlrd4z2Xf2elq79GsPYrZ0XdZgMfVzP37SbAP9t51V+QF4PriR1rauZ2IGkacAmmKWCIwwyOJRufDJejsjpa+2PZbl+X-sTUageTr6U1VDm04h9UoU16HM25rPtZ1Ihc71xH9Y95GbL7xqmgOdEMUkYtTWxcRzdLsv8fL-DV-sXNbTdduHZr2unbrF3BFd6jD3dR1a-3lkFK9jvvVnn3OcRI--VrVtZy7YNBWuoVavvzo4jAeIEsH8Uo+Ht5o6lGMx3YcewF++N5YTSdFaThhp0gtBTO8E6ZITzmhFqRc2al3wj1IiER+rn3xpfa+BphZjUYq3ViwtO4LT4stBW3tN4SWYKrXaO8F7jyelPBQBtrpG0oWPJeetLZryBiQ762955j2QYfQKwV3bel9P6NgQZb6hy4A-SOz9o5lXfrjBOP9Cok1TmVDO1Nqq1XAY1SBhc2o4Q5l1ZWFcIjCL9AGIMGDm4TRAOLduHE8Ey0Wj3FeRCdacJVttChPDTbe2XtPehs9GG+OOmbSevdkGeNtqEve7DnYg1dsfCG4Bax81rkEiRF4w4gAjk-CAaV5FZQ-njAmf4VEpzJuo4Bmis7aNzropmmFi6GL8GXExCDUlsnrPqIJ1jRbMTbrg+aziCFxBAqQOAYRlbBDbDADs1A+gAH4wh2nxLyXgABeYiCjhabRHN8bCKz6owU6KZbZuQOKCWsv3TxQ8Ql-SoSw2hM856POYeE5ebC1nr0csrGJ7zPLxIPok-ImkGD1haPgBRt9RxwCzvgVIS4gA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

A file of your project, a `SKILL.md` or one of their folders can be a symlink. Its target has to be
inside the Git repository which holds the project, and outside the Git data. Without Git it has to be
inside the project. Else compilation stops with `Link not allowed`. A
[registry folder](https://getpromptscript.dev/guides/registry/index.md#imports-inside-a-local-or-configured-registry) follows its own
rules. A registry folder which your project links out of the repository follows them only below its
`@namespace` folders.

### Merge Behavior

When you use `@use`, all blocks from the imported file are merged into your file:

- **TextContent**: Concatenated (source + target), with automatic deduplication of identical content
- **ObjectContent**: Deep merged (the imported source wins same-shape key conflicts)
- **ArrayContent**: Unique concatenation (preserves order, removes duplicates; the number `1` and the text `"1"` are two values)

A skill name that is already there is allowed only with an equal definition: the
same fields, the same files for `references` and `scripts`, the same `into`
folder and the same registry folder (`@name`) of the file. Texts are equal by their
value, not by the place where they are written.
Another definition is the error `Duplicate skill name(s) detected`. Of two equal
definitions the first one stays, their lists are not joined, and the order of
`@use` does not change which rules report. An imported file can be reported at an equal
definition of the project. A block below
the `@use` can still change the skill, from syntax `1.5.0`.
An `@inherit` below the `@use` gives the same error when both skills come from a
`SKILL.md` and are not equal.

For incompatible block shapes, the existing target body wins. Under syntax
`1.5.0`, later declarations can modify the merged result, so a local block,
`@extend`, or `@override` placed after `@use` can become the final value. See
[Composition and Precedence](https://getpromptscript.dev/reference/language/composition/index.md) for the normative matrix.

```promptscript
# Source: @core/guards/security
@restrictions {
  - "Never expose secrets"
}

# Target: ./project.prs
@use @core/guards/security

@restrictions {
  - "Follow OWASP guidelines"
}

# Result after merge:
# @restrictions contains both items (source first, then target)
```

### Alias for @extend Access

When you provide an alias, imported blocks are also stored with a prefix for use with `@extend`:

```promptscript
@use @core/typescript as ts

# Now you can extend imported blocks
@extend ts.standards {
  testing: { coverage: 90 }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODt+FmoYAHosRzR4RmoINCwxZVMi1j4AOQteR3cdDCsiDk9jMmZqDhkAIyhmRgBrOGKxzhlTCjgRTwxqcWVAqwV4LAhWdTDgHWYANxg1dRgwgE5s3kKCkHy6dGweEQIAq0xqdQacCaLSwVFoIAYLHYnCwPF4AGU3GhyBBpLJ5LZeERSOQ7NQPMocE8YBReH02pgZoYwAoqbxxEs3FoRBc2HQxBNWMw2qIqhgoPYMCsNDTikIRLwTsEIKFwiDKuD6o1mq08sE4AkRMk1eksrkQHESBBCJcwlhyTAfN9+LsRuIDkdFXEWFIwsgIgAFKBSmA4ZhQKTUWR7d2HCIAXTiHF2l2uvH9ICDIbDEae0bdHoTTuKVV2zUYvNYxziAFo1VnGKHw5HeKX7RAKxA2Hl8r94wwUdRHPhidEaTR6CBHrQu6x8KlfkA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

:::tip[When to Use Alias]

- **Without alias**: Simple include/mixin behavior - blocks are merged directly
- **With alias**: When you need to selectively extend specific imported blocks
  :::

### Block Filtering

Control which blocks are imported using the reserved `only` and `exclude` parameters:

```promptscript
# Import only skills and context blocks
@use ./shared-config(only: ["skills", "context"])

# Import everything except knowledge
@use ./shared-config(exclude: ["knowledge"])

# Combine with template parameters
@use ./shared-config(exclude: ["knowledge"], mode: "strict")

# Combine with alias
@use ./shared-config(only: ["skills"]) as shared
```

**Rules:**

- `only` and `exclude` are mutually exclusive — using both is a validation error (PS021)
- Values are block type names: `identity`, `context`, `standards`, `knowledge`, `skills`, `shortcuts`, `commands`, `guards`, `restrictions`, `agents`, etc.
- A name can also be a `"""` text block
- Unknown block names produce a warning (for forward compatibility)
- Block filtering does not apply to `@inherit` directives

### Skill Filtering

When importing from a repository or directory that contains multiple skills, control which individual skills are imported using the reserved `includes` and `excludes` parameters:

```promptscript
# Import only specific skills from a remote repo
@use github.com/owner/repo/skills(includes: ["code-review", "testing"])

# Import all skills except specific ones
@use github.com/owner/repo/skills(excludes: ["legacy-support"])

# Combine with version pinning (version comes before params)
@use github.com/owner/repo/skills@2.10.0(includes: ["code-review"])

# Combine with block-level filtering
@use github.com/owner/repo/skills(only: ["skills"], includes: ["code-review"])
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz4ASTJmaixDVihHWTQYRghIRlkAa2goZVVmEjFeahgSZg4BmDRmH343ODt1Exw3ACMKXQB6C1YYajXBibW4DqgugAoIVkYoNyk4MOQIlikAWkGANwgYcwi6cJAOOCw53UEQAugBKIqsUrlSpiY7tTrKIiMcZVOANJotarwKYzOYLZarXobSzbXbjZgHI6nZFXG53CKwdQYRiOJ5wNxoCaVUEQ1jFXgAYV6S3OdnMC14r22cAgRjQ51YQN4J2ltDlVl0BiWMDAFTsmDUJDgfOms1481whPWmzJe0ph0R-AATBRUtkcmcLnT4AymMxnm8Pl8QODIXxhSRRVteBLcLwllBmIw2k9YNKoCpoBxqEDcebLYsVjbSTt7VTESc2LU-Y7jnBQT9zpdrr7ePd-YGYO9PryQPk6OhsHhECBC9bibayxSK-WqLQQAwWOxOFgeLwAMqc8gfGRyBQ4OxEUjkOzUDzKQ+DCi8AByI3sGFhzDAB7s4mTbi0IkBbB+GE8XhWAfURBgwTNMBTDQYAoKYhBEXhAisEIUjHAli0nUtyX2OsujyYI4ASERkl+dIslyEA4hICBCHOMIsHPGA4kNUhbkQuJgmrRwAH4wgBXNWHUXgAF5fmPaImMo5DgmbH04F42QGOVUSInE098N4QoCimAEAPEJ9xGUJDgkeGA-QABSgFkYBwZgoCkahFL0gzQTif5AUEiyrJRWz7O2JzPBc0MfC0-hBn4iBGF-VgjLiJ5fks6zfIcsYIqijU8nyftBxATBcHwccMJIEktmnHDqTgF03Q9D0aHof0Vy4Uc+C3LkoF3WR5FsXg1NgAYL14K8YLvB9DSqF8314D9GC-VdsA1f9AOAqpQJgcDHyg9QYLg-x2OQiBQl+QqiWKqdsIdCqqvdHINMIxISLSTIbqk4JqNo1h6MY5in1YsJjOCawWxuBSIsEkSxKidSXs0kKdJEQLqEMvaTIDMz2wiRKfLslLdIR7xguQ9ygS8pLsf83H9MR1ztN8cKlPSthYuQ+KMe8myyccuncwZ-kpKy-IQQYVdqEcfBepgurFxANVZTYfBUn7IA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

**Rules:**

- `includes` and `excludes` are mutually exclusive — using both is a validation error (PS021)
- Values are skill names (the keys inside the `@skills` block, matching the skill's frontmatter `name`)
- A name can also be a `"""` text block
- If neither is specified, all skills are imported (current behavior)
- Skill filtering applies to imports that produce a `@skills` block (directory imports, remote repo imports)
- Can be combined with `only`/`exclude` block filters — they operate at different levels (blocks vs skills within a block)
- When combining with version pinning, the version must come before the params: `@use github.com/owner/repo@2.10.0(includes: [...])`, not after
- If an excluded skill is a dependency of an included skill, resolution will fail — this is expected user error

## Content Blocks

Every block and `@extend` body uses the same ordered content model. A body can
interleave properties, free-form text, dash list items, and inline `@use`
declarations:

```promptscript
@context {
  project: "Checkout Service"
  """Shared context appears at this point in the body."""
  - "Keep payment data out of logs"
  @use ./team-context
  environment: production
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34WdiIsXkCre1cAKxhGLBSQAGEcBoBrdwqAZRhqADcIRhg84NiQCJ6cDGppHTYOQgqMNDQYWeVsBRwle2YIbUOduwAjZnFHCgmx3gBacJAAaRgYNHsnLQrxbFFuwzAvCgzHUcFu-DccDsFAA9BxSHdSkssHFOENXKwvmEaBc3I0IGwfPkQPk6OhsHhECB4SREYtylRaCAGEjOFgeLwem41lAIPM5CdeERSOQ7NQPMp2nMKLwAHLMCqYagVZiA2y8cTMRhuL7YAmsOhiTy8VgKsS8OYYKAfRgdDQwa6+IQiSpxCChR40ullZa3OAJETJR7pLK5SbVEgQQiHMJYcWjArFOAiTyzcTKKrBFhSMLICIABSgGBGOGYUCk1FkKZ+1G8IAAunEOMnDupcwWiyWyxWqxhU7WIo3E745snqMMsPqM3EHh3izBS+X+hb4HGJ-q8sT8vWGGzqI58MLog6aPQQAN+nB9fhUiSgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The parser preserves this source order. Tools that consume the canonical AST can
read the ordered `body.entries` sequence directly. Existing integrations can
continue using the mutable `Program`, `Block`, and `BlockContent` interfaces,
which remain available as a compatibility projection.

### @identity

Core identity and persona definition:

```promptscript
@identity {
  """
  You are an expert frontend developer specializing in React.
  You write clean, maintainable, and well-tested code.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34IKXYTR15Aq3CQWLqagE13MWo7DCsiNBhqLBVXdk4ZKQA3GChmbupZbsYIDCgIAC8IVnVrXgAlGAxGLAo45rdec2oTO0ZYDrpeEgxVkVWMACNYG46Zc3GoAFoOOA4MhYUgONXqeXyIHyAF0GJwsNRHPgiKRyDAqLQQAwxrQIGx8KkoUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The identity block defines who the AI assistant should be.

**Formatter Behavior:**

| Formatter       | How @identity is used                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| **GitHub**      | Included in the output as introductory text                                                            |
| **Claude**      | Placed at the beginning of CLAUDE.md                                                                   |
| **Cursor**      | If it starts with "You are...", used as full intro; otherwise generates "You are working on {project}" |
| **Antigravity** | Included in project description                                                                        |

:::tip[Best Practice]
Start your `@identity` with "You are..." for consistent output across all formatters.
Multiline strings are automatically dedented: the indentation that all lines share is removed. A tab
goes to the next tab stop of four. A line that is deeper keeps the rest, also the first one, so four
more spaces make an indented code block, and a nested list keeps its levels. Text that starts on the
line of the opening `"""` is not measured: the common indentation of the lines below it is removed.
Nested lists and code get flat this way, for example `"""- parent` with its children below. Start them
on a new line, so the first line counts and the nesting is kept.
:::

### @context

Project context and environment:

```promptscript
@context {
  project: "Checkout Service"
  team: "Payments"
  environment: production

  """
  Additional context as text.
  This service handles payment processing for the e-commerce platform.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34WdiIsXkCre1cAKxhGLBSQAGEcBoBrdwqAZRhqADcIRhg84I5SZoAFJy1TMd5OIddWObCaZnE3Rog2IurYkAWAQUkTXdYMKB02DkIKjGU7rAo4gBUcJVl+oZHeHAwnlgykwjjmNWYIzgcAgrHUKmY1AU7UWAFpdEJqH8HFgwIiSK8DkdiT58iB8gBdBicLDURz4IikcgwKi0EAMAb9GFsfCpclAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Supports both key-value properties and text content. `project`, `languages`, `runtime`, `monorepo`, `techStack` and `architecture` get dedicated rendering; every other property renders as a `Label: value` list item under the context section.

### @standards

Coding standards and conventions using category-based arrays:

```promptscript
@standards {
  code: [
    "Use clean code principles",
    "Prefer hooks and composition patterns",
    "Write tests for all code (80% coverage minimum)",
    "Use vitest as the test framework"
  ]

  naming: [
    "Components: PascalCase",
    "Functions: camelCase",
    "Constants: UPPER_SNAKE_CASE"
  ]

  documentation: [
    "Document all public APIs",
    "Use JSDoc format"
  ]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344EU8ManFlQKsdZikw5DjgiIBVODtGWAwrFil7aghWRghyeAi6ZvCQAAVqGDAYal4cZmYAa2UemV00ZjgTCCNMLA5qVjgJqYiAdUGOBXhTFWZljCgoOv6ACgAObIApHUAG5LDR2EhDCAkNwkACUV1qLRA7TswJMTzEylsj1KKjUQnMr3WeWCAF0irVWKQhupGtcQABhZhkNicUxhGYYOCMd6M7kwRHBZEAMQ8jCwRwuYV5Qig-I6QuFEWZFzKHN4rRmMwAogAlAD6AGUAHIAQQA0jqDYyzUadaTeBTWHFxMxGLD2dgpfSkdMACLuz3ad6fNBuABGUAgjF4ZpmAElLiBJn62h1eAApI2B2NgV4kbCO535ED5MkMdnURz4IikMZUWgpkCg2hS-CpMtAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Standards are organized by category with each category containing an array of human-readable rules. **You can use any category name** (e.g., `code`, `naming`, `security`, `api`, `documentation`) - all keys are supported and will generate corresponding subsections in the output.

:::note[Backwards Compatibility]
The `errors` key is automatically mapped to `error-handling` in the output for backwards compatibility.
:::

#### Structured Keys: git, config, documentation, diagrams

Four keys render as dedicated sections instead of code-standard subsections: `git` (commit conventions), `config` (tool configuration), `documentation` (doc standards), and `diagrams` (diagram preferences). Each known field gets specialized rendering (e.g. `git.format`, `git.types`, `diagrams.format`). GitHub and Antigravity link the commit format to `git.reference` when it is a URL or a path; other text is listed as `Reference:`.

**Custom fields are kept.** Any extra key inside these objects renders as a generic `Label: value` list item - `true` renders as a bare label, `false`/`null` are dropped, nested objects render inline as `key: value` pairs. Known fields accept the same shapes: `true` emits the built-in wording, while a string replaces it with your own text:

```promptscript
@standards {
  git: {
    format: "Conventional Commits"
    branch: "(feat|fix)/{project}/{issue-id}"
    mergeRequest: {
      title: "merge commit summary"
      description: "purpose and issue link"
    }
    requireReview: true
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344EU8ManFlQKtedRMwmuDgsGZqEmwUkABhNgA3TiwINgwoXl6SEhM4PObeACM1VkYcLoAKMBhsAB9IQgBKAHpgGmYAKxhGLHzjpTg3GABaCHFCkDjgoWp1GAAlGAAjg9So0Ps0hlhYF0vj8dMxJiZZG5JhVHLM5rwpHBGNQIGghmwumg3NQ0Mw4HYMJ5jHB7nYoBBWABrdHBQq1YLUQFuCBc-59CAwcxhLDUB5xdn5ED5AC6DEG1Ec+CIpHIMCotBADAGtGGrHwqWlQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Renders on Markdown instruction targets (e.g. Claude Code, Factory AI) as:

```markdown
## Git Commits

- Format: Conventional Commits
- Branch: (feat|fix)/{project}/{issue-id}
- Merge Request: title: merge commit summary, description: purpose and issue link
- Require Review
```

:::note[Cursor target]
Cursor uses its compact `key: value` style instead of humanized labels (`- branch: (feat|fix)/{project}/{issue-id}`, `- requireReview`).
:::

Free-form text is also supported via a triple-quoted string:

```promptscript
@standards {
  """
  ## Security

  - Validate all inputs
  - Never log secrets
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344EU8ManFlQKtwkFj62u4+AGUYRjdqE0ci2oBaXgA1DCgIcWw7EahrNDdTOIGAORgANxhqXihmdVl26mE4OIa8-JB8gF0GTixqR3wiUnIYKloQBjXaCDZ8VLOgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

:::note[Per-target support]
Free-form text renders under the code standards heading on every target, above any keys declared in the same block. Headings in the text are shifted to nest under that heading.
:::

### @restrictions

Things the AI should never do:

```promptscript
@restrictions {
  - "Never expose API keys or secrets in code"
  - "Never commit sensitive data to version control"
  - "Always validate user input before processing"
  - "Never use deprecated APIs"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35qeCxqCEYsCDZlQKteAFpwkAA5GAA3GGpeIjRmODsAQQAFAEleAGsYRzMewcZS02sdZik84OaI9q6e3RITWU44Ewgu3nFsUSx5XZOjFnZXKA2mlqGocydlDowoCEuHF4bkGPQgrDQbiwvAARjAwMxSvZXIx4CdWOpXls2p1usDBhcYDQYIxsNJeKMxnA8vkQPkALoMTjlRz4IikcgwKi0EAMO41Vj4VJ0oA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Restrictions are concatenated during inheritance.

In a text block, each line is one list item. Nested items, the indented lines of an item, indented code
below a blank line and code fences stay in the item above them. Indented code at the start of the text
has no item above it, so each of its lines is an item. So is each line of a code fence which is never
closed. A `---` line is left out and ends the item above.

A named field in this block is printed as one more list item, after the list and with its name as a
label. For example `network: "no uploads"` gives `- Network: no uploads`. `true` prints only the name.
Fields that are `false`, `null` or empty are not printed.

### @shortcuts

Custom commands for quick actions:

```promptscript
@shortcuts {
  "/review": "Review code for quality and best practices"

  "/test": """
    Write unit tests using:
    - Vitest as the test runner
    - Testing Library for DOM testing
    - MSW for API mocking
  """

  "/refactor": "Suggest refactoring improvements for cleaner code"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq3CQAHpqGAA3CBhzCJSQACU2jvMdZikVct4ARzcMKBNHMU9eACN4LHs1RiwIRng8uIjGjjgsbobYkDjggHVqEzsPEwVV5Tc4CFZ1REveAFpeADU7scxMpbE9gdQPKwYNRvn8ACqrd7qXgAGQgSzU1HmYHGABEAPIAWXBWw+cN4RIAylcxtReABBAAKAEleCRmIwANbI-YXflFeoHFpgDCbcqnCJUtzqdSrXgisVYcrI4xkVytGBaGq4+mMWAYaF6kYwPL5ED5AC6DE4WGx+CIpHIMCotBADE1tAgbHwqQtQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Shortcuts from child files override parent shortcuts with the same name.

#### Cursor Slash Commands (1.6+)

Multi-line shortcuts are automatically converted to executable slash commands:

| Shortcut Type | Output Location              | Behavior                                    |
| ------------- | ---------------------------- | ------------------------------------------- |
| Single-line   | `.cursor/rules/project.mdc`  | Listed as documentation in Commands section |
| Multi-line    | `.cursor/commands/<name>.md` | Executable via `/name` in Cursor chat       |

**Example:**

```promptscript
@meta { id: "cursor-slash-commands" syntax: "1.0.0" }

@shortcuts {
  # Single-line → documentation only
  "/review": "Review code quality"

  # Multi-line → .cursor/commands/test.md
  "/test": """
    Write unit tests using:
    - Vitest as the test runner
    - AAA pattern (Arrange, Act, Assert)
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdJgFdazagFo4UDHBxKWJEhlZi4MwXACe7DIUkyAjBQAM9owF8prV9w2KsjWVjjDXQUEAYkEAZQhWAHNYJShImEFAJMJBMWYfPnMsCDZBNigTQOkQAHpqGAA3CBgAdxkrEAAlSuqawRYxRIBHWQx4rEKQVyLQgFlZKGy4hOTBCh8FahLtXX04Eo44LAoSMSKZDfgseuKZM9YgoIB1aggOQVlWO8FNvwe4SKjEIqClQQA1O5HQTqF44RKvQTUR6sGDUH6CP4AQRRgkwWA41AuAAokdRqHoojA6IIkYwsCSkXA4HCsABKfZDJmuJwgJwAXQYnCw1BM+CIpHIMCotBADAqcI+bHw1jZQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Generates `.cursor/commands/test.md`:

<!-- output:cursor for="cursor-slash-commands" file="commands/test.md" -->

```markdown
Write unit tests using:

- Vitest as the test runner
- AAA pattern (Arrange, Act, Assert)
```

<!-- /output -->

:::tip[Using Cursor Commands]
Type `/` in Cursor chat to see available commands, then select to execute.
:::

#### GitHub Copilot Output

Shortcuts are handled differently based on their type:

| Shortcut Type                 | Output Location                    | Behavior                                            |
| ----------------------------- | ---------------------------------- | --------------------------------------------------- |
| Simple string                 | `copilot-instructions.md`          | Listed in `## shortcuts` section                    |
| Object without `prompt: true` | `copilot-instructions.md`          | Listed in `## shortcuts` section (uses description) |
| Object with `prompt: true`    | `.github/prompts/<name>.prompt.md` | Generates separate prompt file                      |

#### GitHub Copilot Prompts

To generate `.github/prompts/*.prompt.md` files for GitHub Copilot, use the object syntax with `prompt: true`:

```promptscript
@meta { id: "github-prompts-example" syntax: "1.0.0" }

@shortcuts {
  # Simple string → listed in ## shortcuts section
  "/review": "Review code for quality"

  # Object with prompt: true → generates .github/prompts/test.prompt.md
  "/test": {
    prompt: true
    description: "Write unit tests"
    content: """
      Write unit tests using:
      - Vitest as the test runner
      - AAA pattern (Arrange, Act, Assert)
    """
  }

  # Agent mode prompt with tools
  "/deploy": {
    prompt: true
    description: "Deploy to production"
    mode: agent
    tools: [run_terminal, read_file]
    content: """
      Deploy the application to production:
      1. Run tests
      2. Build the project
      3. Deploy to staging
      4. Run smoke tests
      5. Deploy to production
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEAHMIuAK4AjALQ1mZLHFVFS5GDMFwAnuwyFJMgIwUADPaMBfKa1fc4OZtSyNF24VdBQQBiQQBlCDJYYyxqCFZZQUAkwkEoCDgOMVFWULDPb19-OGMYRiwINiDpEAB6ahgANwgYAHcZKxAAJSaW1sEWMRhBMG9BAEdFDHSsExlXarCAeWUAKzKsQVaFHEENLUk4xWHU2U4Yamx4QQp5JWVa-bRtWo5MqmpNZ4oSMWqZV7wLAdQK5YJ7T4HQRHQxg4JDOCMeLPSqsToAdXiHEEilYCmhQLg8zhAzYHHYnXmIGq4MEmIUw1x+LeAUUcASskQNPBqkEADUGZlBBgSrhhizBNRcawLtzgryAIJKvbYDjUXIACgV1EuiRgdEECvKBoVcDgFywAEpuVTicEXG4wWEFWd2IISMwhhCvpttrhocxmFAiWCAUNyMw5khQbSnlhDlLYbSEUiICi2J0ACIwCMmAPesSKcqou3gj1DSQYV3AklYQPByTIKWsAD6apICWmBoaGDELcgsAAutyWOxOPGaraScFs7noThhhg0OQIIxsKj8xpC8WM3LBLZBF1cQTMiHacEAEwUQQAIUU0GyYu963Ke4AzNfZ1BI-nMlWOXuAAs15HrkcAegA1uKhJ7gArJ+ObfnmdYFkWFRVCStrUmCDpOCATiDgw47UCY+B6NEMAfPQICNBc7JsPg1j4UAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property      | Type     | Required | Description                              |
| ------------- | -------- | -------- | ---------------------------------------- |
| `prompt`      | boolean  | Yes      | Must be `true` to generate a prompt file |
| `description` | string   | Yes      | Shown in prompt picker UI                |
| `content`     | string   | Yes      | The prompt instructions                  |
| `mode`        | string   | No       | Set to `"agent"` for agentic prompts     |
| `tools`       | string[] | No       | Tools available in agent mode            |

:::note[Output Mode Required]
Prompt files are only generated when using `version: multifile` or `version: full` in your target configuration:
:::

    ```yaml
    targets:
      - github:
          version: multifile  # Enables .github/prompts/*.prompt.md
    ```

**Generated file** (`.github/prompts/test.prompt.md`):

<!-- output:github for="github-prompts-example" file="prompts/test.prompt.md" -->

```markdown
---
description: 'Write unit tests'
---

Write unit tests using:

- Vitest as the test runner
- AAA pattern (Arrange, Act, Assert)
```

<!-- /output -->

#### Antigravity Workflows

For Antigravity, shortcuts with `steps` property generate workflow files:

```promptscript
@shortcuts {
  "/deploy": {
    description: "Deploy the application"
    steps: ["Build the project", "Run tests", "Deploy to staging"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq3CQAHopcmZHCLC64OCpOEZqCDQsCDYUkAARGFbHBRw7DDRyCEZsEdY87tkONDgw5AiAITdoGVt7VwArGEYsCLoGgCUPBXhTO4bJ6YV5OBF1CFY6giAF04oUCiB8sCGJwsNRHPgiKRyDAqLQQAwAG4wWhrfCpSFAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property      | Type     | Description                    |
| ------------- | -------- | ------------------------------ |
| `description` | string   | Workflow description           |
| `steps`       | string[] | Ordered list of workflow steps |

Generates `.agent/workflows/deploy.md` with numbered steps.

### @params

Configurable parameters:

```promptscript
@params {
  strictness: range(1..5) = 3
  format?: enum("json", "text", "markdown") = "text"
  verbose: boolean = false
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35MNRJlQKtZLGoIRixWeDgwtVZ1GAAKdIoAVgBKXgBeXgBmOLBmahJsAH4wzjcSDoiAKzlWCLpwkA5CLE3t6eoAa3ELDZAB4Yjd-ZA4gDcYagAjZjgYMLfmWAwrYbAGCgHx8+RA+QAugxODVHPgiKRyDAqLQQAwnrQIGx8KlwUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Syntax        | Description                                           |
| ------------- | ----------------------------------------------------- |
| `name: type`  | Required parameter                                    |
| `name?: type` | Optional parameter                                    |
| `= value`     | Default value, rejected when it does not match `type` |

Available types:

| Type              | Accepts                   |
| ----------------- | ------------------------- |
| `string`          | Any string                |
| `number`          | Any number                |
| `boolean`         | `true` or `false`         |
| `range(min..max)` | A number within the range |
| `enum("a", "b")`  | One of the listed strings |

### @guards

Runtime validation rules and file targeting:

```promptscript
@guards {
  maxFileSize: 1000
  allowedLanguages: [typescript, javascript, css]

  # Glob patterns for file-specific rules (used by multifile formatters)
  globs: ["**/*.ts", "**/*.tsx"]

  """
  Additional guard rules as text.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH351NwxqcWVAq14SJIAxfQBlCAAvGDDU7O64jCgoC2kAGQxWUo14MOQsRzR4RmoINCw6XgArDAA3DDgFpZWdODgAXSKavgBxAYAje2wOalZlMGZqFX0AWjg5xghIRl41DcsGUAAo3HBpLxro5asCsH99CpXnUsA84ABKOLqG5wKYRABUBIA9ASKKYIqtCSSyaZCBFTqw4rEQHlggBBSQmCBsPq8cYVQHAgw7BRELAUZms6U+fIgfLHBicLDURz4IikcgwKi0EAMTYwWg81j4VLyoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The `globs` property is used by multifile formatters (GitHub, Claude, Cursor) to generate path-specific instruction files.

#### GitHub Copilot `applyTo` Integration

When using `version: multifile` or `version: full` for GitHub Copilot, the `globs` patterns generate separate instruction files with `applyTo` frontmatter:

```promptscript
@meta { id: "guards-applyto-example" syntax: "1.0.0" }

@guards {
  globs: ["**/*.ts", "**/*.tsx", "**/*.spec.ts", "**/*.test.ts"]
}

@standards {
  typescript: [
    "Use strict TypeScript with no any types",
    "Prefer interfaces over type aliases"
  ]

  testing: [
    "Use Vitest for unit tests",
    "Follow AAA pattern (Arrange, Act, Assert)"
  ]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEAHMArhmpi4AWgxpyATyzNVRUuRgzBcLewyFJMgIwUADA5MBfKazfcFSlcLeDBslDMAEZwksgyAFSRAPSRFFhwMnTSINFxCXCEyanp8XBoMIyZOVGx8RxwWCUgALpuru6s3FUYrGLecL6s-lhahXCM1BBoWOF+-qkAqnAwpljDjFiCACr9MADKQyPLAO4QuIKszIJtWoJ9A8kT-jIACtQwYDDUouwvYBiM8ILMAG4vC7rU5QCAYWZJEATepNXrwLAQViycY9SYyGZzABqB3hgjAzFe8lYBwu8MhdBuqQAYswoEFdoIAILMwSYLAcag9AAUjOo1DashgKUZS2FcFm1CwAEoZNCGiBnLUGJwFlp8AYyJQaPQQADaBA2PgbAqgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

This generates:

**`.github/instructions/typescript.instructions.md`:**

<!-- output:github for="guards-applyto-example" file="instructions/typescript.instructions.md" -->

```markdown
---
applyTo:
  - '**/*.ts'
  - '**/*.tsx'
---

# TypeScript-specific rules

- Use strict TypeScript with no any types
- Prefer interfaces over type aliases
```

<!-- /output -->

**`.github/instructions/testing.instructions.md`:**

<!-- output:github for="guards-applyto-example" file="instructions/testing.instructions.md" -->

```markdown
---
applyTo:
  - '**/*.spec.ts'
  - '**/*.test.ts'
---

# Testing-specific rules

- Use Vitest for unit tests
- Follow AAA pattern (Arrange, Act, Assert)
```

<!-- /output -->

:::note[Version Required]
Path-specific instruction files are only generated with `version: multifile` or `version: full`:
:::

    ```yaml
    targets:
      - github:
          version: multifile
    ```

#### Named Instruction Entries

For projects with multiple path-specific instruction files, use named entries in `@guards` to generate individual instruction files with their own `applyTo` patterns:

```promptscript
@meta { id: "named-guards-example" syntax: "1.0.0" }

@guards {
  angular-components: {
    applyTo: ["apps/admin/**/*.ts", "apps/webview/**/*.ts"]
    description: "Angular component coding standards"
    content: """
    Use OnPush change detection for all components.
    Always implement OnDestroy for cleanup.
    """
  }
  inversify: {
    applyTo: ["apps/api/**/*.ts"]
    description: "InversifyJS DI coding standards"
    content: """
    Use constructor injection with inject decorator.
    Register all bindings in the container module.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEK1IwxAWgDmAVwzUxcRUVLkYMwXACe7DIUkyAjBQAMdwwF8prF9zUatwl4MEZWalAaiixkbJxYcJLAPr5+aOTGACrMksgyGAlwAPQYYiQQrNkAVMUlFJEydNIgmWg5AO4wAEYAbhAwDSVlxRVwMgC6sb5i8IzUEGhYEGyWIACCAapB1IKhaOHsa8xihcpGAqxinv0gw9vsEXMyN6xxggCqcDCCAPKsAAqqcDhrOP7KF6jDiMaZsQRgZirDBQKDbMKsCJwCjneZQBoYYxwURkWB8LbvAAi8Cw1GYxghULWsH8qjQKLucRuZzOjOcjMKrRgtAgYGM0XOdSgyVSgnStSyuTQEG65UqICGjJGYwmUxmrDmAElWFyeXyAFIAZUEhM1212AQO-mOmlO5xYl3Y1xZ5yeLwdcFJqlBVMKACsYKD1YIGhBcKJWAHQYJRixqNgoQz7gAlGDKCCe7l+WGCZqFC3KbGFQS4d1sASFLMkHbLGBJpku1m+dmOECOAYMCLUYz4XS4us0eggXVwdX4KxtoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Each named entry generates a separate instruction file per target:

- **Multifile targets** (`version: multifile` or `full`): `.claude/rules/<name>.md`, `.cursor/rules/<name>.mdc`, `.github/instructions/<name>.instructions.md` with `applyTo` frontmatter, and `.factory/skills/<name>/SKILL.md` with scope info in the description
- **Antigravity** (any version): `.agent/rules/<name>.md` with glob activation

Named entries support three properties:

| Property      | Required | Description                                             |
| ------------- | -------- | ------------------------------------------------------- |
| `applyTo`     | Yes      | Glob patterns for file targeting (alias: `paths`)       |
| `description` | No       | Human-readable description (defaults to `<name> rules`) |
| `content`     | No       | Full instruction content (triple-quoted markdown)       |

Named entries and `globs` + `@standards` auto-split can coexist in the same `@guards` block.

#### Merge Behavior with `@use`

When multiple `@use`'d files contribute `@guards` blocks with named entries:

- Named entries from different files are preserved as separate keys (ObjectContent deep merge)
- If two files define the same entry name, the importing file's entry takes precedence
- `globs` arrays are concatenated with deduplication

### @skills

Define reusable skills that AI assistants can invoke:

```promptscript
@meta { id: "skills-example" syntax: "1.0.0" }

@skills {
  commit: {
    description: "Create git commits"
    disableModelInvocation: true
    context: "fork"
    agent: "general-purpose"
    allowedTools: ["Bash", "Read", "Write"]
    content: """
      When creating commits:
      1. Use conventional commit format
      2. Include Co-Authored-By trailer
      3. Never amend existing commits
    """
  }

  review: {
    description: "Review code changes"
    userInvocable: true
    content: """
      Perform thorough code review checking:
      - Type safety
      - Error handling
      - Security vulnerabilities
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEHADW0KHAC0RUuRgzBcAJ7sMhSTICMFAAzmtAXymtb3eYrjDbgwSxIkIWScFdvBMXhGagg0LAg2IxAAYWoYbBhBAHNvd2ZPbzgZfzcxCDgMACNYAFlmIKgASVYAN2ZGbEjWSSxqAFdNVgD09iIfaXBmajkc7oCMZM4BmSnWGGoMKGU0duo0ZjhNEFzBJahmAHcYMQAVZmYlSWQZACEMOBwZOkGAJQSxZ8GAdVCOGQAursWH12NEcjtxj1vjhOO54k1WMl0pksHBELs3KZBABVLa9WrTZpLFFeLCCMDDEjYTGCABMFEENUYUHaQUEMWYygAgu1cMMTspbjpBG0MNAFrSAMyMgByMEJ1D2fFYYkERAKESRpKyuwhYzcNjs43itQgMEOvl2QTgITCESibwV5sO6XZjBwGCR8ANAXaW2oNXqjRKMFaHS6PRBHDBg31UICAAUFpTqCRRThhsx2skcG6kqaXe5YYwFEiMQm3MpBKcdGgkoUwPwdLTqwBRajUYaCT2qqAQJGtwQAZRgjDW3hFtXaUHmiyK0G85uyCf1kMNtisICsAIY02oOnwajIlBo9BAirgzXwxm3QA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property                 | Type     | Formatter                     | Description                                                        |
| ------------------------ | -------- | ----------------------------- | ------------------------------------------------------------------ |
| `description`            | string   | All                           | Human-readable description                                         |
| `content`                | string   | All                           | Detailed skill instructions                                        |
| `disableModelInvocation` | boolean  | GitHub, Claude, Grok, Factory | Prevent model from auto-invoking skill                             |
| `userInvocable`          | boolean  | GitHub, Claude, Grok, Factory | `false` hides the skill from the user, in Grok also from the model |
| `context`                | string   | Claude                        | Context mode: `"fork"` or `"inherit"`                              |
| `agent`                  | string   | Claude                        | Agent type: `"general-purpose"`, etc.                              |
| `model`                  | string   | Claude, Grok                  | Model to use while the skill is active                             |
| `allowedTools`           | string[] | Claude, Factory               | Tools the skill can use, also as one text                          |

Skills are output differently based on the formatter:

**GitHub Output** (`.github/skills/commit/SKILL.md`, version: full):

<!-- output:github for="skills-example" file="skills/commit/SKILL.md" -->

```markdown
---
name: commit
description: 'Create git commits'
disable-model-invocation: true
---

When creating commits:

1. Use conventional commit format
2. Include Co-Authored-By trailer
3. Never amend existing commits
```

<!-- /output -->

**Claude Output** (`.claude/skills/commit/SKILL.md`, version: full):

<!-- output:claude for="skills-example" file="skills/commit/SKILL.md" -->

```markdown
---
name: 'commit'
description: 'Create git commits'
context: fork
agent: general-purpose
allowed-tools:
  - Bash
  - Read
  - Write
disable-model-invocation: true
---

When creating commits:

1. Use conventional commit format
2. Include Co-Authored-By trailer
3. Never amend existing commits
```

<!-- /output -->

### @agents

Define specialized AI agents for target platforms with native agent support:

```promptscript
@meta { id: "agents-example" syntax: "1.1.0" }

@agents {
  code-reviewer: {
    description: "Reviews code for quality and best practices"
    tools: ["Read", "Grep", "Glob", "Bash"]
    model: "sonnet"
    content: """
      You are a senior code reviewer ensuring high standards.

      When invoked:
      1. Run git diff to see recent changes
      2. Focus on modified files
      3. Begin review immediately

      Review checklist:
      - Code is clear and readable
      - Functions and variables are well-named
      - No duplicated code
      - Proper error handling
    """
  }

  debugger: {
    description: "Debugging specialist for errors and test failures"
    tools: ["Read", "Edit", "Bash", "Grep", "Glob"]
    disallowedTools: ["Write"]
    model: "inherit"
    permissionMode: "acceptEdits"
    skills: ["error-handling", "testing-patterns"]
    content: """
      You are an expert debugger specializing in root cause analysis.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEBgDmnLHAC0RUuRgzBcAJ7sMhSTICMFUwAYtAXymtb3eYrjDbgwSzExl1GADcIMADuMNSSwK5ugp5wjNQQaFgQbEYgAEp+AYHOHjCCYMzUggCOAK4YUBBYOoIYrGKCAEbwWII0GIyJjPAyEW5YzMxQcJLIMukYYjJ00iAA4j5oUzOzUMwNSzIAQhhwODIAur2CJMyeUClwbKz8PayR7mwc7Ck9IEduAJrMJTU+NdqcJKFHKCHz+IIhQScOAlOKsOSCHAQOQ4bQCOoYahiOAUWzvQQAdRwnFErF8zAA1jAJPjTIJUiU7nJKlEIGAwIJ+gDcj4uux3Dhago4PiAEwUQQAMWYjBKzjYx1ObIC9UgsBFd3uggAzBLNjBmXcwZlRCQ+GIINgYFAdHjNfd0uDAgKYIwKRU4FhEPjlIIAMKnXIQbKwTE1OqgmATDANWA+qWMjpJVjOWr1XyYy2x+C-XLBKBQZSsUjU+MAOWYURK5AgjCt9Ry8YACtRmGhISFW4VBXUKvCjq9bm4bHZNZ4GiU5ApQi57VF4LF4olkjMACIwCdTiDw7TtxiWj0tfKFTsFVMRjievIYaCw7pvOf9QbDQSjNJRyYgaYyACiFqwGwgNsuyAfMMCLF+yyrOsICHHOFpwOUqzBGIAAqAxDCMMgEnEHAHEcJxnCk27ErhQ6RO21AkMGcDJgAsoGKTtF0CR-pUIoPvccAUtAmGvjIp7UMoPZiH2ciAZeiTwsomBYBw1Apvhc4sOwigvG8nFal8PyYrktRQoQlEtOOk7TruroHhAABe24ItuoIDC0dZynpxY2rROIDhp5EjlYIBWPsDCKNQOj4GoZCUDQ9AgL4IS0Ww+DGP5QA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property              | Type     | Required | Description                                                                          |
| --------------------- | -------- | -------- | ------------------------------------------------------------------------------------ |
| `description`         | string   | Yes      | When the agent should be invoked                                                     |
| `content`             | string   | No       | Additional system prompt for the subagent                                            |
| `tools`               | string[] | No       | Allowed tools (inherits all if omitted)                                              |
| `model`               | string   | No       | AI model to use, mapped to each target's model names                                 |
| `reasoningEffort`     | string   | No       | Target-native reasoning level                                                        |
| `specModel`           | string   | No       | Model for Specification/planning mode (GitHub, Factory only)                         |
| `specReasoningEffort` | string   | No       | Reasoning effort for spec mode: `low`, `medium`, `high` (Factory only)               |
| `disallowedTools`     | string[] | No       | Tools to deny (Claude, grok only)                                                    |
| `permissionMode`      | string   | No       | `default`, `acceptEdits`, `dontAsk`, `bypassPermissions`, `plan` (Claude, grok only) |
| `skills`              | string[] | No       | Named skills available to the agent                                                  |
| `mcpServers`          | string[] | No       | Named top-level MCP servers available to the agent                                   |
| `sandboxMode`         | string   | No       | Target-native sandbox policy                                                         |
| `nicknameCandidates`  | string[] | No       | Candidate display names for spawned agents                                           |
| `handoffs`            | array    | No       | Delegation entries (`label`, `agent`, `prompt`, `send`; GitHub only)                 |
| `maxTurns`            | number   | No       | Maximum agentic turns before stopping (Claude, grok only)                            |
| `memory`              | string   | No       | Memory scope: `user`, `project`, `local` (Claude, grok only)                         |
| `background`          | boolean  | No       | Run the agent as a background process (Claude, grok only)                            |
| `isolation`           | string   | No       | Isolation mode: `worktree` (Claude, grok only)                                       |
| `targets`             | object   | No       | Per-target field overrides, e.g. `targets: { claude: { tools: [...] } }`             |

`tools` and `disallowedTools` may also be one string or text block, with names
separated by commas or line breaks. A name may start with `- `. A value that
names no tool, such as `""`, a number or an unbound `{{name}}`, is an error
(PS033), because a target would leave every tool open. An item of a list names
one tool.

GitHub Copilot reads `tools: []` as no tools. Claude, grok and factory have no
documented way to write it: the key is left out, the agent gets every tool, and
the compile warns (PS4003). The warning does not fail the build, so name the
tools instead. `tools: []` in `targets.claude`, `targets.grok` or
`targets.factory` is an error (PS033).

See [Per-Target Overrides](https://getpromptscript.dev/features/agents/index.md#per-target-overrides) for
`targets`, the Factory and Claude Code tool name mapping, and `includeAgents` /
`excludeAgents`.

Every canonical field has an explicit per-target status in the
[Field Support Matrix](https://getpromptscript.dev/features/agents/index.md#field-support-matrix). A field a
target cannot represent is reported with a `PS4003` compatibility warning
(agent, field, target, and supporting targets) and omitted, never dropped
silently.

Agents output by platform:

**GitHub Output** (`.github/agents/code-reviewer.md`, version: full)

Supports `description`, `content`, `handoffs`, and `mcpServers` (inlined from
the referenced `@mcpServers` entries), plus `tools`, `model`, and `specModel`
under mapping:

- Tools: `Read` → `read`, `Grep`/`Glob` → `search`, `Bash` → `execute`
- Models: Copilot names from the [model catalog](https://getpromptscript.dev/reference/models/index.md); floating aliases pick the
  newest release, listed in [Floating Aliases](https://getpromptscript.dev/reference/models/index.md#floating-aliases), and `inherit` is
  omitted

An agent entry can also configure a server itself, with a `command` or a `url`.
An entry without them names a `@mcpServers` server, and `disabled`,
`enabledTools` (or `tools`) and `disabledTools` limit it. What a limit does
depends on the agent file:

| Target  | A limit                                                                                                   |
| ------- | --------------------------------------------------------------------------------------------------------- |
| Claude  | Goes to `disallowedTools` and `tools`, see below                                                          |
| GitHub  | Narrows `tools`, or leaves the server out with `PS4003` when it cannot                                    |
| Codex   | Is written, but Codex does not apply it. The agent gets the servers of the session, with `PS4003`         |
| Cursor  | Has no effect, with `PS4003`. Cursor subagents inherit all tools, and the server name is listed as before |
| Grok    | Has no effect, with `PS4003`. Grok reads the Claude agent file but does not limit MCP tools by it         |
| Factory | Leaves the server out with `PS4003`                                                                       |

Codex agent files keep the server tables for older versions. An inline server of
a Codex agent is also reported with `PS4003`. The files have `command` and `args`
for a `command` list, and `http_headers`, `env_http_headers` or
`bearer_token_env_var` for `headers`.

`enabledTools`, `enabled_tools` and `tools` can all be written, also in
`@mcpServers`. Only a tool which every list has stays, and
PS035 warns when they have none in common. A value which is no list, such as
`tools: "read"` or `disabledTools: "read"`, is a PS035 error and allows no
tool. `disabledTools` and
`disabled_tools` add up. `enabled: false` is the same as `disabled: true`.

Claude Code adds `mcpServers` to what a subagent inherits, so leaving a server
out removes nothing. A disabled server is denied with `mcp__<server>` in
`disallowedTools`, and each disabled tool with `mcp__<server>__<tool>`.
The same limits of a top-level server count for an agent which only names it.
`enabledTools` only narrows the `tools` list of the agent. A tool of the server
stays when your list already grants it and the `@mcpServers` server allows it. An
agent without a `tools` list, or one which would have nothing left, is denied the
whole server, with `PS4003`. The same holds for a `tools` list with a pattern
which also matches other names, such as `*` or `mcp__*`, and for a pattern such
as `get_*` in a limit. `"*"` in `disabledTools` denies the server. Your own
`disallowedTools` stay.

GitHub narrows such a server or leaves it out. The agent files of Cursor and Grok
do not apply the limits, which gives `PS4003`. Factory and Codex give no warning,
because `.factory/mcp.json` and `.codex/config.toml` have the limits of
`@mcpServers`, also for agents.

A Claude agent gets `PS4003` for every tool which its `tools` list names and a
limit takes, with the name of the limit.

Claude Code joins the server and the tool with `__`, so `mcp__s__t__read` can be
`read` of a server `s__t` or `t__read` of a server `s`. It counts as a tool of
the server with the longest name. When a limit of `s` also names a tool such as
`t__read`, the agent gets the tool only if both servers allow it. Else `PS4003`
names both servers. Rename one of them.

The value of an inline header such as `Authorization` is written into the agent
file as it is. PS035 warns when it is a literal value and the header is
`Authorization` or has a key-like name, such as `X-Api-Key`. It warns the same
way for a literal value after a flag such as `--token`. Use a variable reference,
such as `${TOKEN}`.

An `env` value is always text. Numbers and booleans are written as text, and a
list, a map other than `{ fromEnv }` or `null` is a PS035 error.

A Claude agent gets the `timeout` of an inline server from `timeoutMs` or
`timeout`, when it is 1000 or more. A lower value is left out with `PS4003`,
also for Grok, which writes the same agent files.

Each inlined server keeps `url` and `headers` (`http` and `sse`), `command` and
`args` (`stdio`), `env`, and `enabledTools`, written as `tools`. Variable
references such as `${TOKEN}` stay as written. Without `enabledTools`, `tools` is
`["*"]`, because Copilot requires it. A server with `disabled: true` is
left out. `disabledTools`, `timeoutMs` and the `headers` of a `stdio` server are
reported with `PS4003` and omitted. GitHub passes on only variables whose name
starts with `COPILOT_MCP_`. A `${NAME}` without this prefix in `headers`, `env`,
`args` or `url` is written and reported with `PS4003`, and so is a `$NAME` which
is a whole value.

<!-- output:github for="agents-example" file="agents/code-reviewer.md" -->

```markdown
---
name: code-reviewer
description: Reviews code for quality and best practices
tools: ['read', 'search', 'execute']
model: Claude Sonnet 5.6
---

You are a senior code reviewer ensuring high standards.

When invoked:

1. Run git diff to see recent changes
2. Focus on modified files
3. Begin review immediately

Review checklist:

- Code is clear and readable
- Functions and variables are well-named
- No duplicated code
- Proper error handling
```

<!-- /output -->

**Claude Output** (`.claude/agents/code-reviewer.md`, version: full)

Supports `description`, `content`, `tools`, `disallowedTools`, `model`,
`permissionMode`, `skills`, `maxTurns`, `memory`, `mcpServers`, `background`,
and `isolation` (`reasoningEffort`, `specModel`, `specReasoningEffort`,
`sandboxMode`, `nicknameCandidates`, and `handoffs` are reported with
`PS4003` and omitted):

<!-- output:claude for="agents-example" file="agents/code-reviewer.md" -->

```markdown
---
name: code-reviewer
description: Reviews code for quality and best practices
tools: ['Read', 'Grep', 'Glob', 'Bash']
model: sonnet
---

You are a senior code reviewer ensuring high standards.

When invoked:

1. Run git diff to see recent changes
2. Focus on modified files
3. Begin review immediately

Review checklist:

- Code is clear and readable
- Functions and variables are well-named
- No duplicated code
- Proper error handling
```

<!-- /output -->

:::note[Agent Platform Features]
Agents can reference `@skills` and `@mcpServers`. Project lifecycle automation is defined
separately through `@hooks`. Target-native support varies by formatter.
:::

### @local

Private instructions not committed to version control:

```promptscript
@local {
  """
  Private development notes and local configuration.
  This content is not committed to git.

  Local environment setup:
  - API keys are in .env.local
  - Use staging backend at localhost:8080
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34oZkYMKF5Aq3CQWLqagAVqCAA3bDspVphStC0sXlZmDmUMT15S8sqWVkh1NzUsCDYKOIAVHCUdNg5tLaGB3RITDhkseXUTVdY4gBkyit5OVohXVn7ZYTc0RDiAWl4AEFGgBJXgAaxgjlG1DsECsFGeFEmFX+vAAqnA7HARJdWOpeAAjDCMSHjbATB5QHDMHGIAAc2UZcXqeXyIHyAF0GJwsNRHPgiKRyDAqLQQAxurRlqx8KkOUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Or with key-value properties:

```promptscript
@local {
  apiEndpoint: "http://localhost:8080"
  debugMode: true
  customPaths: ["/tmp/dev" "/var/local"]

  """
  Additional local notes...
  """
}
```

:::note[@local Output]
The `@local` block generates `CLAUDE.local.md` when using the Claude formatter with `version: full`. This file should be added to `.gitignore`.
:::

### @commands

Alias for `@shortcuts`. The `@commands` block is functionally identical to `@shortcuts` — both define command aliases. Use `@shortcuts` in new files; `@commands` is supported for backward compatibility.

A file may declare either block once. Before syntax `1.5.0`, `@shortcuts` and `@commands` in one file are merged into one block. From `1.5.0`, they are two blocks with the same name and PS048 reports the second one.

```promptscript
@commands {
  "/review": "Review code for quality and best practices"
  "/test": "Write unit tests with Vitest"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35dEgxPZUCrcJAAemoYADcIGHMIlJAAJSaW8x1mKRVmal4ARzcMKBNHMU9eACN4LHs1RiwIRng84IjajjgsdpqAdWoTOw8TBSXlcxMcXgA1c4O8-JB8gF0GTixqR3wRFI5BgVFoIAYjRgtAgbHwqQ+QA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @knowledge

Reference documentation and knowledge:

The canonical form is free text. Keys and dash list entries are a legacy form (PS038).
Every target renders them as a `Label: value` list under a Knowledge heading.

Targets with their own command sections print `## Development Commands` and `## Post-Work
Verification` there when the section holds a fenced code block. A section ends at the next `## `
heading which is outside code blocks, indented code and list items. A section without a code block
stays with the rest of the text.

A named field is written as `Label: text`. When its text has more than one line and starts with a list,
a code fence, indented code, a heading, a table, a quote, a thematic break, a link reference such as
`[docs]: https://example.com`, a footnote or an HTML block such as `<div>`, it starts below the label.
There is a blank line between them when Markdown needs one. A text of one line and other tags, such as
`<rules>`, stay behind the label. A line such as `[Version]: 1.2.3` stays behind the label too, unless
its target starts with a scheme such as `https://`, with `/`, `./` or `../`, or other text uses
`[Version]`. With a `<` in the text, no use counts.

The values of a list are joined with commas in fields such as `languages` and in nested fields. When a
value ends with a list, a heading, a table, a quote or another such block, the next value starts below
it, behind a blank line and without a comma. A value of one line, such as `> 5`, keeps the comma.
Below such a block it stays text: its mark is escaped, as in `\> 5`.
In a code fence without a closing fence, each next value is a line of the code, without a comma or an escape.

In every block, a line that is indented by four columns or more after a blank line is indented code
and stays as written, also a `#` comment in it. In `@restrictions` it moves into the
list item above. A list or a closed code fence is not taken for
indented code. A fence indented by four columns or more without a closing fence opens no block. Its
closing fence can be indented less, when it belongs to the block. A marker without a pair is a guess.
Cursor prints most text as written.

```promptscript
@knowledge {
  """
  ## API Reference

  ### Authentication
  - POST /api/auth/login - User login
  - POST /api/auth/logout - User logout

  ### Users
  - GET /api/users - List users
  - GET /api/users/:id - Get user by ID

  ## Architecture Notes

  The service follows a clean architecture pattern with:
  - Controllers for HTTP handling
  - Services for business logic
  - Repositories for data access
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34Aa1YLWHF1O0CrcJBYhrruPgBBAAUASV4AJRgwGGpORhgi5pbeVrdbdghGbAg2OIBaXnaAeQBlABVeAHoMNAgD6Zw9qGZ1CCtVgFU4Qd4Lq9YVta3dg6OT3HPL9ywvDuD2oT3+0zGwRafHugzgbwA4gBRT6HY5uEHKVYAGSUgIxcMRKP2aL2BNoe0QEBkqwRwl45N4ACNHLxOgARSG8CataiMHAmGCMLBuIa8AByzA48NedW2ODsIIAbnM7GBmFALuZlKJGLAMFYMHyBRxhaK7JgsBxqFZzCYcIg3gBhNhYVyauEqZiggAS2227V4OAN4ig13Ub02gxVI2U6tBTIx13gymeczefTQzDgJm9EAM8d44mwogwjFjMuCjTy+RA+QAugxOG7HPgiKRyDAqLQQAwlXDFqx8Kk60A" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @examples

Structured few-shot examples for AI assistants (requires syntax `1.2.0`):

```promptscript
@meta {
  id: "commit-style"
  syntax: "1.2.0"
}

@examples {
  feat-commit: {
    description: "Feature commit with scope"
    input: "Added user authentication with JWT tokens"
    output: "feat(auth): add JWT-based user authentication"
  }

  multiline-example: {
    input: """
      const x = users.filter(u => u.active).map(u => u.email);
    """
    output: """
      const activeEmails = users
        .filter(u => u.active)
        .map(u => u.email);
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFNmJEhCwBaOFgCeseWIlxN7DIVnyAjBQBMFAAy7WAXzFjuRUuXjC9gsDGyqWJRVZUXEJQSl4RmoINCwINlMQADE-LABXahhBQOUsQQB3FRxBOBY0GHtwyVY0dKwkgEEpSKlBdLgYakEMepxOeMZsBPEi3EEAKQB1ABVBLGYAa044KvDmerqGuXA0gApe3ABKWQwWydnVACMMTraOrp6+gYgh+LY1p1ZvEnSoeKgEFYMFUbjIsBC3gkQK2SV0ICh4RYrA0gkIggAvO1OrQKJB-l09ulMQA+doUDCMeIANxgRwoJAwaCJpPJMEZ0COAG5EfC1hINlhYTs+WFqsjUZSaTAAKIcqBwTHYrqrMXVQR46AcagsjFk9IUqkQWlHRHVBlM3X6ijsjCcnlqvkIsJfBwgBwAXQYA2omnwYI8VFoIAYtNoI3wZndQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property      | Required | Description                               |
| ------------- | -------- | ----------------------------------------- |
| `input`       | Yes      | The input the AI receives                 |
| `output`      | Yes      | The expected output the AI should produce |
| `description` | No       | Human-readable label for the example      |

`input` and `output` are text: a string or a text block in triple quotes. A number, `true` or
`false` is printed as text too. The warning PS023 reports an object, a list, `null` or an empty text, an
entry that is not an object, and `examples` of a skill that is not an object.

Examples can also be defined inline within a `@skills` entry via the `examples` property, scoping them to that specific skill.

See the [Examples guide](https://getpromptscript.dev/guides/examples/index.md) for a full walkthrough.

### @workflows

Defines portable workflow definitions. Available since syntax `1.1.0`. Targets that support workflows emit dedicated workflow files (e.g. Claude emits `.claude/workflows/<name>.md`).

```promptscript
@workflows {
  release: {
    description: "Prepare release"
    content: """
      Review changes, validate packages, and prepare release metadata.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35zZmoAazAoC2VAq15qGFgMOBgwuuDgqThGagg0LAg2FJAABUbMRoammBaYPM6dNg52EdiQOMWAJRgANwgYcx0cDFZ1eDpeXYwoCHFsO0xGco0LsU97CYwpxubW3iEInuIgom3CGwhcUKBRA+QAugxOFhqI58ERSOQYFRaCAGLsYLQhqx8KlYUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Each workflow entry is an object with:

| Field         | Required | Description                       |
| ------------- | -------- | --------------------------------- |
| `description` | No       | Short description of the workflow |
| `content`     | No       | Workflow instructions (multiline) |

### @hooks

Defines portable lifecycle hooks. Requires syntax `1.4.0`. Formatters map portable events to each
target's native event system and configuration format.

```promptscript
@hooks {
  protect-generated-files: {
    event: "pre-tool-use"
    matcher: "Edit|Write"
    script: {
      path: ".promptscript/scripts/protect.mjs"
      interpreter: "node"
      args: ["--strict"]
    }
    cwd: "project"
    timeoutMs: 5000
    statusMessage: "Checking generated files"
    continueOnFailure: false
    enabled: true
  }
}
```

Portable events:

| Event                  | Description                         |
| ---------------------- | ----------------------------------- |
| `pre-terminal-command` | Fires before a terminal command     |
| `pre-tool-use`         | Fires before a tool invocation      |
| `post-tool-use`        | Fires after a tool invocation       |
| `session-start`        | Fires when a session begins         |
| `setup`                | Alias for `session-start`           |
| `user-prompt-submit`   | Fires when the user sends a message |
| `subagent-start`       | Fires when a subagent is launched   |
| `notification`         | Fires on notification events        |
| `stop`                 | Fires when the agent stops          |

Each hook entry is an object with:

| Field               | Required | Type     | Description                                                                        |
| ------------------- | -------- | -------- | ---------------------------------------------------------------------------------- |
| `event`             | Yes      | string   | Portable event name (see above)                                                    |
| `command`           | One of   | string[] | Non-empty source argument array                                                    |
| `script`            | One of   | object   | Repository-local script descriptor                                                 |
| `cwd`               | No       | string   | `"project"` or a forward-slash path relative to project root                       |
| `matcher`           | No       | string   | Target-native tool name matcher pattern                                            |
| `timeoutMs`         | No       | number   | Timeout in ms (100-600000)                                                         |
| `statusMessage`     | No       | string   | Status message shown during execution                                              |
| `continueOnFailure` | No       | boolean  | Whether to continue if hook fails                                                  |
| `enabled`           | No       | boolean  | Whether the hook is enabled (default: true)                                        |
| `targets`           | No       | object   | Target-specific overrides, including an optional replacement `command` or `script` |

Exactly one of `command` or `script` is required. A `script` object contains:

| Field         | Required | Type     | Description                                                |
| ------------- | -------- | -------- | ---------------------------------------------------------- |
| `path`        | Yes      | string   | File under `.promptscript/scripts/` using forward slashes  |
| `interpreter` | Yes      | string   | Whitelisted executable name                                |
| `args`        | No       | string[] | Additional arguments, preserved without shell re-splitting |

Supported interpreters are `python3`, `python`, `node`, `deno`, `bun`, `ruby`,
`php`, `perl`, `bash`, `sh`, `zsh`, `pwsh`, and `powershell`. The compiler
requires the path to exist as a regular file and rejects traversal and symlink
escapes from `.promptscript/scripts/`. Browser compilation applies the same
location checks to the virtual filesystem.

Shell interpolation (`$()`, backticks, `${...}`) is forbidden in command
arguments, and `command` must contain at least one argument - PS034 rejects
empty arrays and hooks without an executable command are omitted from target
output. Target adapters preserve argument boundaries when they serialize an
array or script descriptor as a native command string. Script paths and
arguments are shell-quoted as data.

`cwd: "project"` requests execution from the resolved PromptScript project root. Other `cwd` values
must be portable relative paths and resolve from that root. Absolute paths, backslashes, empty path
segments, `.` segments, and `..` traversal are rejected. Hook configuration location does not set
the command working directory.

`matcher` uses each target's tool vocabulary, such as Factory `Execute` or `Read` and Claude
`Edit|Write`. GitHub emits it only for `preToolUse`, `postToolUse`, `subagentStart`, and
`notification`. A matcher written for one target can match nothing on another, so review generated
hook files per target.

A matcher has no effect on `user-prompt-submit`. Its output does not reach the model on every
target, see [User prompt hooks](https://getpromptscript.dev/features/automation/index.md#user-prompt-hooks).

Target overrides use the target name as the key:

```promptscript
targets: {
  factory: { matcher: "Execute" command: ["node", "check-factory.mjs"] }
  vscode: { script: { path: ".promptscript/scripts/check.py" interpreter: "python3" } }
  github: { enabled: false }
}
```

VS Code Copilot Agent Hooks are emitted separately at
`.github/hooks/promptscript-vscode.json` when a `vscode` override is present.
They use PascalCase events, camelCase tool input fields, and currently ignore
matcher values. GitHub Copilot CLI and cloud-agent hooks remain in
`.github/hooks/promptscript.json` and use lower camelCase events.

`multifile` and `full` modes emit target-native hook files. `simple` mode
preserves its single-file contract and reports a compatibility warning.

| Target         | Output                                   | Event naming    | Timeout field |
| -------------- | ---------------------------------------- | --------------- | ------------- |
| Factory Droid  | `.factory/hooks.json`                    | PascalCase      | `timeout`     |
| GitHub Copilot | `.github/hooks/promptscript.json`        | lower camelCase | `timeoutSec`  |
| Claude Code    | `.claude/settings.json`                  | PascalCase      | `timeout`     |
| Cursor         | `.cursor/hooks.json`                     | lower camelCase | `timeout`     |
| Codex          | `.codex/hooks.json`                      | PascalCase      | `timeout`     |
| Gemini CLI     | `.gemini/settings.json`                  | PascalCase      | `timeout`     |
| Windsurf       | `.windsurf/hooks.json`                   | snake_case      | -             |
| Grok Build     | `.grok/hooks/promptscript.json`          | PascalCase      | `timeout`     |
| VS Code Agent  | `.github/hooks/promptscript-vscode.json` | PascalCase      | `timeout`     |

GitHub output uses the version 1 repository-hook schema shared by Copilot CLI
and cloud agent. Factory output uses the preferred dedicated project hook file.
Factory still accepts `hooks` inside `.factory/settings.json` only as a
fallback. `prs compile` reports `PS4002` when that fallback file still carries
a non-PromptScript-owned `hooks` key. `prs hooks install factory` migrates
unambiguous legacy entries, preserves unrelated settings, and refuses partial
migrations when event names or entries are ambiguous.
Formatters report `PS4002` when a target cannot represent an event or
optional field instead of silently dropping it.

When `@hooks` is removed or stops emitting, the CLI deletes the obsolete hook
file (`.factory/hooks.json`, `.github/hooks/promptscript.json`, or
`.github/hooks/promptscript-vscode.json`) only when every command in it carries
the PromptScript ownership marker, and prunes managed directories (such as
`.github/hooks/`) that the removal leaves empty.

Every built-in target has an explicit hook capability classification. Targets
without native project hooks and modes that cannot emit additional files
report `PS4002` with a fallback such as `prs compile --watch`. See
[Hooks and Workflows](https://getpromptscript.dev/features/automation/index.md#hook-capability-matrix) for the
complete 50-target matrix and project-root behavior.

### @mcpServers

Defines project-local MCP (Model Context Protocol) server configurations. Requires syntax `1.4.0`. Servers are mapped to target-native MCP config files.

```promptscript
@mcpServers {
  security-scanner: {
    transport: "stdio"
    command: ["node", "./tools/security-scanner.mjs"]
    env: {
      LOG_LEVEL: "info"
    }
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH0FGNABlGGoAN0rlQKtZGEY3ahNHAFo4RgxWVkqw+uDgrDVWODRmaiwUkDgscQhmPKGdZhISHtDeZAjWZikIunCQCgB6LGZmKDhTuCaWts7u3sqKEgArOAiAXTjgziqAz+QwAMgB5ADiAH0QQBRABqsJBMwgrDASxAwMKDWx+RA+W+DE4I0c+CIpHIMCotBADBqtEWrHwqXxQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Field       | Required | Type     | Description                           |
| ----------- | -------- | -------- | ------------------------------------- |
| `transport` | Yes      | string   | `stdio`, `http`, or `sse`             |
| `command`   | Yes\*    | string[] | Non-empty argument array (stdio only) |
| `url`       | Yes\*    | string   | HTTP(S) URL (http/sse only)           |
| `env`       | No       | object   | Non-secret environment values         |
| `timeoutMs` | No       | number   | Timeout in ms, above 0                |

`headers` must be an object with quoted strings, and `enabledTools` and `disabledTools` lists of quoted strings.

`timeoutMs` is written with the key which the tool documents:

| Output                                  | Written as                                |
| --------------------------------------- | ----------------------------------------- |
| `.mcp.json`                             | `timeout`, left out below 1000 (`PS4002`) |
| Factory, Gemini CLI and Qwen Code files | `timeout`                                 |
| `.agents/mcp_config.json`               | `timeoutSeconds`, in seconds, rounded up  |
| `.roo/mcp_settings.json`                | `timeout`, in seconds from 1 to 3600      |
| Codex files                             | `startup_timeout_sec`, `tool_timeout_sec` |
| The OpenHands file                      | `timeout_ms`                              |
| Other JSON files                        | `timeoutMs`                               |

Plaintext values are rejected for secret-bearing environment keys. A reference,
such as `"${API_TOKEN}"` or `"Bearer ${API_TOKEN}"`, is no plaintext value and
is written as it is, when it is the whole value. A default, as in
`"${API_TOKEN:-abc}"`, counts as plaintext. Use
`{ fromEnv: "NAME" }` to read a variable when the server starts. PromptScript
writes the reference form of the file and reads no environment variable:

| Output                                                     | Written as    |
| ---------------------------------------------------------- | ------------- |
| Claude Code, Grok, Factory, Gemini CLI and Qwen Code files | `${NAME}`     |
| `.cursor/mcp.json` and `.vscode/mcp.json`                  | `${env:NAME}` |
| Claude and GitHub agent files                              | `${NAME}`     |
| Codex files, for a variable with the env key's name        | `env_vars`    |

Other outputs have no documented form. They omit the value with a warning. GitHub
passes an agent only variables whose name starts with `COPILOT_MCP_`.

`command` is a single array in source, and each target serializer splits it into
that target's native shape. JSON hosts receive the executable in `command` and
the remaining entries in `args`, with `args` omitted when the command takes none:

```json
{
  "mcpServers": {
    "security-scanner": {
      "type": "stdio",
      "command": "node",
      "args": ["./tools/security-scanner.mjs"],
      "env": { "LOG_LEVEL": "info" }
    }
  }
}
```

VS Code is the exception to the wrapper key: `.vscode/mcp.json` nests servers
under `servers` instead of `mcpServers`. TOML hosts write `command` and `args` the
same way under `[mcp_servers.<name>]`.

**Target Support:** The `@mcpServers` block is emitted to target-native MCP config files. See [Configuration Reference](https://getpromptscript.dev/reference/config/index.md#mcp-hooks-and-plugins-support) for the full list of supported targets and their output paths.

Agents can reference MCP servers by name via the `mcpServers` field in `@agents`:

```promptscript
@agents {
  reviewer: {
    description: "Code reviewer"
    content: "Review code changes."
    mcpServers: ["security-scanner", "linear"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34NTlNeQKteahgANwgYcxhqMMrg4Kk4RmoINCwINhSQAGFmKWq6hqbqPPadNg52IYAlScb58cYcDFZ1eApZ9pJGNABlZtrmuDDkCLgYRjcerEcAWi6d1maIunCQKAgXwwMxAAF04oUCiB8qCGGVqI58ERSOQYFRaCAGJdaANWPhUtCgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### @plugins

Defines portable plugin bundles that group skills, hooks, and MCP servers. Requires syntax `1.4.0`.

```promptscript
@plugins {
  security-suite: {
    description: "Security review tooling"
    version: "1.0.0"
    skills: ["security-review"]
    hooks: ["protect-generated-files"]
    mcpServers: ["security-scanner"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35yN3UIVmVAq1kYRjdqE0cAWjg3Exgw6uDgqThGRrQsCDYUkABlOoam3moYADcIGHMFZmYoCvU8nt55mFoR1jH07JztnrgAa2goODDkCLgpxqwWucXliIBdOOCcNcud14DxANGYHEYWGa6k4+2w0makFgcG+v14JEYaEm1D2tHuj2eTVajAwrFY+1RNUKBRA+S+DE4WGojnwRFI5BgVFoIAYuLgh3wqVpQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Field         | Required | Type     | Description                               |
| ------------- | -------- | -------- | ----------------------------------------- |
| `description` | No       | string   | Plugin description                        |
| `version`     | No       | string   | Semantic version, quoted (e.g. `"1.0.0"`) |
| `skills`      | No       | string[] | Referenced skill names                    |
| `hooks`       | No       | string[] | Referenced hook IDs                       |
| `mcpServers`  | No       | string[] | Referenced MCP server names               |

Marketplace publishing and installation are outside the compiler scope.

**Target Support:** Plugins are emitted to `.factory/plugins.json` (Factory), `.cursor/plugins.json` (Cursor), `.codex/plugins.json` (Codex), and `.grok/plugins.json` (Grok).

### @prompts

Defines named prompts with typed inputs. Requires syntax `1.6.0`. The
validator checks every entry. The coding agent targets skip the block, so it
never changes their output. The opt-in `bundle` and `prompt-text` targets
compile the entries, see [Application Prompts](https://getpromptscript.dev/guides/application-prompts/index.md).

```promptscript
@meta {
  id: "acme-support"
  syntax: "1.6.0"
  owner: "team-support"
  risk: "medium"
}

@identity {
  """
  You work for the Acme support team.
  """
}

@restrictions {
  - "Never promise a refund before it is approved."
}

@prompts {
  refund-reply: {
    description: "Answer a customer refund request"
    risk: "high"
    dataClasses: ["pii"]
    compose: [identity, restrictions]
    model: { ref: "claude-sonnet-5-5", maxTokens: 800 }
    inputs: { message: { type: "string", description: "Customer message" } }
    output: {
      decision: { type: "enum", options: ["approve", "escalate"] }
      citations: { type: "list", items: { type: "string" } }
    }
    system: "You answer refund requests for Acme customers."
    user: """
      Customer wrote: {{input.message}}
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgMjPgFo4AVzRpm1LPLES4AT3YZCs+QEYKANgoAGPeMHMA7qxjVzIDqVUatOo4S1BBwANZefFIQaiSOAL5iYtzSnFgQWIbC+nIgenlOAJrMaoIu2mGCYNqCuDCCAIJK9eqa2li1MKQUOfkJSazc1PBYIYzpbHDZTsq5AHIwAG4egjTMJKH1QsNgaqxSggBGMNXDkh2hghia1MzLUj0FiazJa2RYU6JOO3tSysPkQyyL4SCRSeCMEJoCasLwNVhwFwrISMNRwLDrFY-faCYYARzUIyCoJC4S8OAgAHMcMSwdgMABhKAYOBweCyZDyNAQCDyAC6OQkLDIzDZHNS7AyhjouJGYxhcAFTgkJGY4KgwNlYC8jGZanBqjY7iwygArGb5DKSKYACrMMKcOCyAAcdjsgmeoMkrDQag+mr4rIwlJgmsyaFDuXRIVYlMtgnBcEhEGhEDYXgZaIxfGogkDcGDMHkHo9gucft9WGBZbBMEYoTTsOEtUMEa8nFi8eYqcmHPk1zWy3j8ghGGZHH5peVoPrAgVYdbkfkUFCuhAMoyMBITub4aXIGjEFjxfiU69ntBRnRW68xVKGARSNz2IO+MJ6Kmp0azUEqPRmNoR4yzRDwvD6acJEzf8czKW4OGBYAj0rCh80LeILwkPoCgkZ54hAeI+QYNJqEMfAiFIcgYCoWh1xAZZaEbfALHwoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Field                                                 | Required | Type     | Description                                                                                                                                                     |
| ----------------------------------------------------- | -------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| entry key                                             | Yes      | name     | Letters, digits, `_` and `-`, up to 64 characters, unique when case is ignored                                                                                  |
| `description`                                         | Yes      | string   | What the prompt does                                                                                                                                            |
| `system`, `user`                                      | One      | string   | Message text, a quoted string or a `"""` text block. At least one is required                                                                                   |
| `compose`                                             | No       | string[] | Blocks to compose into the system message: `identity`, `context`, `knowledge`, `standards`, `restrictions`, `examples`. Each must exist in the resolved program |
| `model`                                               | No       | object   | `ref` (required) plus `temperature`, `topP`, `topK`, `maxTokens`, `stop`, `seed`                                                                                |
| `inputs`                                              | No       | object   | Name to `{ type, description, options?, default? }`. Types are `string`, `number`, `boolean`, `enum`                                                            |
| `output`                                              | No       | object   | Field name to `{ type, description?, options?, items? }`. Types add `list`, which needs `items`                                                                 |
| `risk`, `owner`, `domain`, `dataClasses`, `reviewers` | No       | mixed    | Governance values. `risk` is `low`, `medium`, `high` or `critical`. `@meta` can hold defaults                                                                   |

The parser rejects a field named `__proto__` in any block with a located parse
error. PS042 rejects `prototype`, `constructor` and any other name that every
JavaScript object has. The names in `inputs` and `output` use letters, digits and
`_`, and start with a letter or `_`. A key also cannot be `index`,
`readme` or a Windows device name such as `con` or `com1`, in any case. When the
file has `@prompts`, `@meta.id` must not contain `..`, must not start or end
with `/`, and each `/` segment uses letters, digits, `.`, `_` and `-`.

**Runtime slots.** `{{input.name}}` inside a string or text block marks a value
the caller supplies later. `name` must be a declared input. A slot has no
spaces, filters or expressions. Write `\{{` to keep two literal braces: the
backslash and braces stand for `{{`, and no slot is read there. Slots are only
live in the entry's own `system` and `user` text. They are not allowed in the
blocks named in `compose`. Slots must be written inside a string, because the
unquoted form `{{input.name}}` does not parse.

Any other unescaped `{{` in `system` or `user` is an error at every syntax
version: `{{ input.name }}`, `{{Input.name}}`, `{{input.a.b}}` and a bare
`{{name}}` all fail PS043. Slots in the system message are allowed but warned
about by PS046, because caller input then reaches the most trusted message.

**Composition.** `@inherit` merges prompts by key: the child's text and scalars
win and arrays are joined. `@extend prompts.<key>` appends text and merges
`inputs` and `output`. `@override prompts.<key>` replaces the entry, and
`@override prompts.<key>.user` replaces one field. `@use` adds the imported
prompts, and a same-key entry with different content is a resolve error.
`@use` does not carry `@meta`, so set governance values on the entries
themselves.

**Diagnostics.**

| Code  | Severity | Checks                                                                                                                                                                  |
| ----- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PS042 | error    | Keys, fields, parameters, contracts, `compose`, governance values, the `@meta.id`, floating model aliases at high risk, sampling parameters the model rejects (warning) |
| PS043 | error    | Undeclared or malformed slots, and slots or dotted names in composed blocks                                                                                             |
| PS044 | warning  | Declared inputs that no slot uses                                                                                                                                       |
| PS046 | warning  | Slots in the system message                                                                                                                                             |

PS045 and PS018 also apply, see [Versions and Diagnostics](https://getpromptscript.dev/reference/language/versions-and-diagnostics/index.md).
PS045 skips fenced code blocks, inline code spans and escaped `\{{`. PS043 and PS045 also skip the
`= value` default of a field, which no target prints and no prompt composes.

## Entries for Some Targets

With `onlyFor` an entry is written only for the targets in the list. Without it, every target gets the
entry. The names are the target names from `promptscript.yaml`. One name does not need a list. It needs
syntax `1.8.0`.

```promptscript
@meta { id: "project" syntax: "1.8.0" }

@guards {
  claude-memory: {
    applyTo: ["**/*.md"]
    onlyFor: ["claude"]
    content: "Keep long notes in a skill, not in CLAUDE.md."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEDWYArGIywzBcAJ7sMhSTICMFABwUADKoC+U1le4BzAK4ZqYuMKuDBjKBntiYAWj4SZmp1SWB3D0EMNHJ1ABVmSWQZACpUgHpUihIxGQBdSI82KHUAMRDkmS8fPwKizzYOdl0QAGkYGDRBKDZbQVZmDlcIVmi1AGtoKDoBodExgGEAGQBBAFUAEQBRHLEKGUjLVnMQc3yGTixQ-CJSchgqWhAGADcYWgg2fD0zoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

`onlyFor` works on the entries of `@guards`, `@skills`, `@agents`, `@shortcuts`, `@commands`,
`@mcpServers` and `@hooks`. It chooses where an entry is written, it is not a secrecy feature.

In a `SKILL.md`, agent or command file the field is `only-for` in the frontmatter. A `.prs` file wins over
it, and it is not written to an output. A file has no `syntax`, so the version of the project counts. The
playground does not read `only-for` from these files, write `onlyFor` in the `.prs` file there.

**Older syntax.** The `syntax` of the file which you compile decides, also for the files which it inherits or
imports. With a version before `1.8.0`, `onlyFor` is a field without a meaning. The entry goes to every
target, and PS018 names the version which it needs. An older compiler ignores the field too, but not in
`@hooks`: there an unknown field is the error PS034. A phase of a composed skill which has syntax `1.8.0` itself
still needs a skill with the same list, also when the compiled file is older.

**Several layers.** Lists are not joined. With `@inherit`, `@use` and `@extend` the strongest layer which
writes `onlyFor` decides, also when another layer writes the other fields. To give an
entry to more targets, or to all targets again, write the full list in the child. When an import limits
an entry which your file writes without a list, you get a warning with the targets which lose it.
The list also stays when one layer writes the entry as a text, such as `build: "Build it"`, and the other one
as an object. An `@override` replaces the whole entry with its list, so write the list in it again to keep it. Without one every target
gets the entry, and PS051 warns with the list which is lost. Add `onlyFor` to
`sealed` of a skill, or use `sealed: true`, to stop a child from changing the list.

**Composed skills.** A [phase](https://getpromptscript.dev/guides/skill-composition/index.md) with `onlyFor` needs a skill with the same
targets. Any other list, or none, stops the build, because all phases are one file. The lists count as they
are at the end, after every `@extend` and in the project which inherits the skill.

**Required guards.** A guard in `validation.requiredGuards`, or one which it needs through `requires`, must
reach every target which its entry file is compiled for: the ones of the top level or of its builds, and the one
of `--target` when it is not in the config. The prompt targets `bundle` and `prompt-text` do not count, as they
write no guards. PS004 reports the targets which its list leaves out.

**With other filters.** `targets` in `@agents` and `@hooks` changes how an entry looks for a target.
`onlyFor` decides if the target gets it. `includeSkills`, `includeAgents` and `excludeAgents` of the config
can only take more entries away.

**Shared files.** Some targets use the same file, such as `AGENTS.md` or a skill in `.agents/skills/`.
One target writes it, and the list of the entry is checked for that target. So a tool can read an entry which
is not for it. `prs compile` warns with `PS4001` when a target in the list does not get the entry, or when
another target of `promptscript.yaml` reads it too. This also counts for a target which `--target` leaves out
now, or whose `includeSkills` leaves the skill out, as its tool reads the folder anyway. A tool can read a file
which its target does not write, for example Cursor reads `AGENTS.md`. The warning knows only the documented
files of each tool, so no warning does not prove that a tool reads nothing else.

`prs validate --strict` and `prs compile --strict` fail on these warnings. The warnings about shared files
come only from `prs compile`. The PS018 of an older syntax fails only `prs validate --strict`.

## @extend Block

Modify inherited or existing blocks:

```promptscript
# Extend a top-level block
@extend identity {
  """
  Additional identity information.
  """
}

# Extend a nested path
@extend standards.code {
  frameworks: [react vue]
}

# Extend multiple levels deep
@extend standards.code.testing {
  e2e: true
  coverage: 90
}
```

### Extending a List

Dash entries in an `@extend` whose path names a list are added at the end of the list. Entries which
are there already are not added again:

```promptscript
@standards {
  testing: ["Use Vitest"]
}

@extend standards.testing {
  - "Cover edge cases"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344EU8ManFlQKsFeCwIVnUw5AiAVTg7ADUTeoiAXR9C1mKiDk9ZMvEKqooOUsb1XhrggFpwkABhZgA3GGpeaXU7RgxOuDz8kHz+hk4sakd8IlJyGCpaEAY92gg2fFS1yAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

This is only for a body with nothing but dash entries. With a text or a field next to them, the new
value replaces the list. The properties of a skill have their own rules, see
[Skill Overlays](https://getpromptscript.dev/guides/skill-overlays/index.md#append-example).

### Extending a Text Value

Fields written into a text value stay next to the text:

```promptscript
@standards {
  naming: """
    Use clear names.
  """
}

@extend standards.naming { cases: { files: "kebab-case" } }
@extend standards.naming.cases { folders: "kebab-case" }
@extend standards.naming.text { """Avoid abbreviations.""" }
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344EU8ManFlQKteVlIIVnUUkFjW2uCAVTg7RlgKutJ4Cji2vMLWYqIOT1ky8QqqinqSRvVeYB0MHrgwzchYXfCQAGsYACMMc4BaRm2YCN58p6nCGZlSjHLKuGWGpoodx2GxUzCgUloLTOlxuQIeIBevmmnA+80WvxWawoHDeILGIAAggA3ZgQGRXc7UGBEiDYCBsX74p4gfIAXQYnCw1Ec+CIpHIMCotBADCJMFo9NY+FSLKAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

In a path, the names after such a value are its fields. `text` is the text itself, unless a field
has this name. `@extend` appends to the text and `@override` replaces it. Writing fields to `text`
is an error.

The field `value` is special for a text without fields: `@extend standards.naming { value: "NEW" }`
makes `NEW` the text. Next to a text with fields, `value` is a field like any other.

This is for `"""` texts. Fields written into a plain string such as `"Use clear names."` replace it.
An object without fields changes neither of them.

A `"""` text which an `@extend` writes to a new name, a map, a list or a string takes its place. It is
a text value too, by path and by name, so a later `@extend` adds fields to it or appends to it.

Some values are strings: everything in `@hooks`, `@mcpServers` and `@plugins`, a whole entry,
`model`, `specModel` and `isolation` in `@agents`, `model`, `context` and the `type` of an input, an
output or a parameter in `@skills`, `mode`, `workflow` and `steps` in `@shortcuts` and `@commands`,
and `activation`, `globs`, `glob` and `files` directly in `@guards`. There, a new text written by
path is a string, and a next text replaces it. A `"""` text by name is read as the string too. Only in
`@hooks` and `@mcpServers`, write a quoted string.

Where an output writes a value as data, a `"""` text is the same as the string: a parameter of a skill
with a `SKILL.md`, a value of an MCP server of an agent and the values of a composed phase. A text
with fields is an object there, with the text as the field `text`.

Some fields can only be text, because an output reads them as one text. Fields written into them are
an error. This is also so for an entry of these blocks which is a text, such as a skill without
fields:

| Block                        | Fields which can only be text                                                                                                                 |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `@agents`, also `targets`    | `description`, `content`, `prompt`, `model`, `specModel`, `permissionMode`, `memory`, `reasoningEffort`, `specReasoningEffort`, `sandboxMode` |
| `@skills`                    | `description`, `content`, `prompt`, `argumentHint`, `agent`, `model`                                                                          |
| `@shortcuts`, `@commands`    | `description`, `content`, `prompt`, `argumentHint`, `agent`, `model`, `allowedTools`                                                          |
| `@guards`                    | `description`, `content`, `prompt`, `excludeAgent`                                                                                            |
| `@workflows`                 | `description`, `content`, `prompt`                                                                                                            |
| `@examples`, also in a skill | `input`, `output`, `description`                                                                                                              |
| `@prompts`                   | `description`, `system`, `user`, `owner`, `domain`, `risk`                                                                                    |

These fields can be a text or an object, but not both. Here only fields next to a `"""` text are an
error:

- `@agents`: `tools`, `disallowedTools`, `skills` and `mcpServers`
- `@context`: `techStack` and its fields, `monorepo`, `languages`, `frameworks`, `runtime`, `architecture`, `diagrams.tool`, and
  `tool` and `packageManager` of `monorepo`
- `@standards`: `format`, `reference` and `maxSubjectLength` of `git`, `format` and `example` of
  `diagrams`, `framework`, `coverage` and `pattern` of `testing`, `languages`, `frameworks` and
  `testing` of `code`, `naming.files`, and `verifyBefore`, `verifyAfter` and `codeExamples` of
  `documentation`

Write such a field with a `!` in `@extend` to replace the text with an object.

In other values of a skill, an object replaces a text, unless the object is empty. A text which has
fields already keeps its text and gets the new fields.

A placeholder such as `{{name}}` or a type name such as `string` cannot hold fields. Written fields
take its place.

An `@extend` which writes a map to a list `items` merges into the map at the end of that list, when
it is the only map there and has at least one field. In a list without a map, a `"""` text at the end
takes the next map or text, also in the values of a skill. This also holds for a list which you wrote
yourself, such as `items: ["a", { b: "1" }]`. Dash entries and a list without maps go in front of that
map or text. A list which holds a text of its own goes after a text, so that the texts keep their
order. Any other list is replaced by a map as usual, for example `items: ["a", {}]`. `items!` replaces
the whole value. In `@skills`, which has no `!`, use `@override skills.review.metadata.items { ... }`.

Dash entries without a written `items`, as in `@extend x { - "e" }`, go in front of the map when
`x.items` is a map with fields. A text or an empty map there is replaced.

Dash entries join the list also when the same statement writes more than them:

- `@extend x.items { - "e" b: "B" }`: the fields go into that map or text. A `"""` text next to the
  entries does the same.
- `@extend x { - "e" items: { b: "B" } }`: the map goes into that map or text. A text in `items` goes
  into that text. Over a list with a map it is an entry of its own, in front of the map.

This also holds for a path: `@extend x.items { c: "C" }` writes into that map or text, and
`@extend x.items.b { d: "D" }` writes below it. The `items` field of a skill itself, such as
`skills.review.items`, does not have this rule.
Dash entries next to an `items` field in an `@extend` of a skill are entries of `items`.
The result is then a list, so a map or text which a later statement writes to `items` replaces it.

### Replacing Regular Block Fields

Syntax `1.3.0` adds explicit replacement for regular block fields. Add `!` after a field name
inside `@extend` to replace its complete prior value:

```promptscript
@meta { id: "project" syntax: "1.4.0" }

@inherit ./company-base

@extend standards {
  testing!: ["Use Vitest"]
  linting: ["Use ESLint"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEDWYArGIywzBcAJ7sMhSTICMFACwUADKoC+U1le4RWOGNQhZBFAPQsyGVuoC0AIww4GCsbIg5WMTUBSIxqMThhK0FBDjgsOwBzAEJJZBkAVWDBADVneBUQAF1kwSg7DNZMvMLigFEAZQAZBpka1nMQczp0bDxEJmYvHwCgmCpaEAYWdk4sfABiQQ6AVzRyCBgouGZUh0EiUnIYQWod1kSHannBADlmF0xqF2YwM5uxMxGDs+FoMmw6IJvFFWB8obcYBgoIJMIwANYYTLzGx8ARJVgpcS6SbTPyBYIyWoaLQ6aQgAwANlMlIJghIEEIdkkWDuIQGNnS0LiCXxKRYYhgLRAAAUoBhGDAcMwoBLqNEhfE+rU0o1moJ8jK5QqlSrHOrYprqlZLKxuM90k5lBA2IlgLVfHTZfLFcrVQiHRAnWwWYNzFUGGtqOp8JcyJQaPQQAA3RxwZ2sfB6IZAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

`testing!` replaces the inherited `testing` value. Unmarked `linting` keeps the normal merge
behavior. Replacement also works after `@use`, with aliased imports, and at nested target paths:

```promptscript
@use ./shared as shared

@extend shared.standards.tooling {
  frameworks!: ["Vue"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODsKAHo4HAxqaTFlatrpIt8iDk9ZGrrxCjgRT1rxOAosZmYoCFZ1XkCrFTUhc2ZqAGs4AEIw5AiANTcYCIBdH3yQfLp0bDxEECaeqloQBhZ2TiweXgBlNzRyCHqcgUODsRFI5Ds1A8yhBdQovAAcswsPZaijmGBgXZxMxGG4tCIsBA2HQxJ1WMixLw6hgoKjGKsNDAKMUhCJZnEIKFwndui0QHE4AkRMkeeksrkBfMSBBCFMwlgoYcCsV+hhBtRhhz5iwpNsIgAFKAYRgwHATKTUWQDcRDY5xDj9KbqfUgI0ms0WmBWtUa7wgE4q3x1frUCCMIlsZRzYIAWh57tN5qglup8EV4cjrDyZ3yRwY72ojnwYOizJo9BAADdvXBiax8KlzkA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

If the field does not exist, replacement sets it. Later overlays operate on the resulting value.
The modifier applies only to direct fields in regular block extensions. Skill properties retain
their dedicated merge and sealing semantics, so `!` is rejected when `@extend` targets `@skills`.

The `!` modifier cannot be combined with a default value: `field!: value = default` is rejected,
because a replacement and a fallback default are mutually exclusive.

### Skill-Specific Extend Semantics

When `@extend` targets a skill definition inside `@skills`, properties follow dedicated merge strategies:

| Strategy          | Properties                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **Replace**       | `content`, `description`, `trigger`, `userInvocable`, `allowedTools`, `disableModelInvocation`, `context`, `agent`, `license`, `onlyFor` |
| **Append**        | `references`, `examples`, `requires`                                                                                                     |
| **Shallow merge** | `params`, `inputs`, `outputs`                                                                                                            |

The text at the content path, `@extend skills.<name>.content`, appends to the content the skill has.
For a skill with a `SKILL.md`, that is its body, or the text an earlier layer replaced it with. See [Skills Found on Disk](https://getpromptscript.dev/guides/skill-overlays/index.md#skills-found-on-disk).

### Reference Negation

Prefix an entry with `!` in an `@extend` block to remove it from the base before appending:

```promptscript
@extend skills.code-review {
  references: [
    "!references/deprecated.md"
    "references/replacement.md"
  ]
}
```

Path matching is normalized (`"!./foo.md"` matches `"foo.md"`). Only works in `@extend` blocks
on append-strategy properties (`references`, `requires`).

### Sealed Properties

Prevent higher layers from overriding specific replace-strategy properties:

```promptscript
@skills {
  expert: {
    content: """..."""
    sealed: ["content", "description"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq14iNBhqLDDq4OCWdk4m8JBYkAp+3rzW2RgMWFDeZAj2jnYIum6pOEZqCDQsCDYIgF04woKQfO2GTupHfCJSchgqWhAGADcGuE3WfFTDoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

`sealed: true` seals all replace-strategy properties, and for a `SKILL.md` which takes the place of the skill also the other frontmatter keys, such as `hooks`. `references`, `requires`, `scripts`, `params`, `inputs`, `outputs` and `examples` remain open. One name can be written without a list, and a
name can also be a `"""` text block. Attempting to override a sealed
property is a compilation error. Append-strategy properties are not affected.

The seal also holds for a local `@skills` block which has a skill with the name of an inherited or
imported skill. The local skill can repeat a sealed value and seal more properties, but it cannot
change a sealed property or remove a name from `sealed`. A `SKILL.md` of the project cannot change a
property which an imported file seals. It can change what the project seals itself.

### Internal Keys

Keys with `__` in front on a skill, such as `__outputDir`, belong to the resolver. It ignores such a
key in a file. You get a warning with the key and its line from `prs compile` and `prs validate`. This
applies to `@skills`, `@extend` and `@override`. Keys below a property, such as `metadata: { __x: "1" }`, stay as written.

### Overlay Consistency Warnings

The resolver emits warnings when an `@extend` overlay drifts from its base.
These warnings are always shown (not gated by `--verbose` or `--strict`):

| Warning            | Trigger                                                                     |
| ------------------ | --------------------------------------------------------------------------- |
| Orphaned extend    | `@extend` targets a block that doesn't exist (base removed/renamed)         |
| Stale skill target | `@extend` inside `@skills` would create a new skill not defined by the base |
| Negation orphan    | `!entry` in `references`/`requires` doesn't match any base element          |

These come from the resolver, not the validator (`PS0XX` rules). `prs compile` and `prs validate`
show them, and `prs validate --strict` does not fail because of them. See the [Skill Overlays Guide](https://getpromptscript.dev/guides/skill-overlays/index.md)
for examples and remediation.

## Values

### Primitive Types

| Type    | Examples             |
| ------- | -------------------- |
| String  | `"hello"`, `'world'` |
| Number  | `42`, `3.14`, `-10`  |
| Boolean | `true`, `false`      |
| Null    | `null`               |

### Strings

PromptScript supports two string syntaxes:

#### Single-line Strings

Use double or single quotes for short, single-line values:

```promptscript
@shortcuts {
  "/review": "Review code for quality and best practices"
  "/help": 'Show available commands'
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq3CQAHpqGAA3CBhzCJSQACU2jvMdZikVct4ARzcMKBNHMU9eACN4LHs1RiwIRng84IjGnBgoNG7eAHIAZTKhjFaMaAwl2GGSEgxPOHOffJB8gF0GJwsNRHPgiKRyDAqLQQAxWjBaBA2PhUn8gA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Supported escapes are `\n`, `\t`, `\r`, `\"`, `\'`, and `\\`. Each escape is
decoded once, from left to right. For example, `"C:\\new"` produces the literal
path `C:\new`, not a newline. This applies to both quote styles.

#### Multi-line Strings

Use triple quotes (`"""`) for content that spans multiple lines:

```promptscript
@shortcuts {
  "/test": """
    Write unit tests using:
    - Vitest as the test runner
    - AAA pattern (Arrange, Act, Assert)
    - Target >90% coverage
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq3CQAHoOOCwIlJBYzvrggHVqEzsPEwV4Grc4CFZ1RDjggFpeADVB1rFlW1G16g9WGGo53kWAQVP7bA5qKwAKY+o1aZg6XmPGLGfjuDh9rABKQ8WABUMNR1MJeAA+ACc2QApDpmAA3fYaGBxLp5fIgfIAXQYnCw1Ec+CIpHIMCotBADGRtAgbHwqWxQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Multi-line strings:

- Preserve line breaks and formatting
- Are ideal for lists, instructions, and documentation
- Can be used anywhere a string is expected

:::tip[When to Use Which]

| Content Type                 | Recommended Syntax |
| ---------------------------- | ------------------ |
| Short description (1 line)   | `"..."` or `'...'` |
| Multiple lines, lists, steps | `"""..."""`        |
| Code examples, documentation | `"""..."""`        |

Both forms are semantically equivalent - choose based on readability.
:::

#### Text That Holds Triple Quotes

A `"""` block ends at the next `"""`, so its text cannot hold one. For such
text, open the block with a long fence: four or more quotes at the end of a
line. Close it with a line that starts with the same number of quotes. All
quotes inside a line are text, including `"""` and shorter runs.

````promptscript
@meta { id: "docstrings" syntax: "1.7.0" }

@context {
  """"
  Write a docstring for every function:

  ```python
  def add(a, b):
      """Add two numbers."""
  ```
  """"
}
````

Use four quotes. If the text holds four, use five. If it holds five, use seven.

Rules:

- Only spaces or tabs may follow the opening quotes on their line.
- The closing quotes are the first thing on their line, after optional spaces or
  tabs. Punctuation such as `,` or `}` may follow, as after `"""`.
- A text line that starts with the same number of quotes closes the block, even
  when it is indented or has text after it. Take a longer fence for such text.
- The text is dedented like a `"""` block.
- A run whose length is a multiple of three, such as `""""""`, is read as empty
  `"""` blocks, not as a fence.
- Some files are valid both with long fences and with only `"""` blocks. Such a
  file is read with long fences when `@meta` declares syntax `1.7.0` or higher.
  With an older or no `syntax` it keeps the `"""` meaning, so files written
  before long fences do not change. Declare `1.7.0` to be sure how a fence is
  read: a declared file that does not parse with long fences reports the error.
  The reading follows `syntax` as written, so `"${V}"` never selects long fences.
- `prs fmt` writes a long fence only for text that holds `"""`. It reads the
  result back, takes a longer fence if needed, and leaves the file as it is when
  no fence gives the same meaning.

Long fences need syntax `1.7.0`. Compiler releases from before this syntax
version cannot read them.

#### Example: Mixed Usage

```promptscript
@shortcuts {
  # Single-line - simple description
  "/review": "Review code for quality and best practices"

  # Multi-line - detailed instructions
  "/deploy": """
    Deploy to production:
    1. Run tests: pnpm test
    2. Build: pnpm build
    3. Deploy: pnpm deploy:prod
  """

  # Single-line - short command
  "/format": "Run prettier on all files"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq14+AGUIVnVYAFooFrt22Qhouyk4RmoINCwINjiIgHpqGAA3CBhzCJSQACVF5fMdZikVct4ARzcMLqxHMU9eACN4LHs1RgnGeDy4vgBZNygJzu6vF6UhE+hkLTgWGobhek1YcGmIBmUnIzEca3CIFiWPqwQAIjBUVcsPIaPsYRM2Ig4sF0rwNh4FA84GE0Kw0CQmZCabwAEwUXgAITc0FC9nZnNuIqg3lxvAAzAKCUTWRLeCioGjEGTZcFsR96k0Wm0YADWD1ZGUKnsSCQMJ5ETMwOU7VgMREGVYaMIJjBqIYrOcoCp9AicfkQPkALoMThQxz4IikcgwKi0EAMBZ+uBw-CpSNAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Identifiers

Bare words are treated as strings:

```promptscript
@meta {
  team: Frontend  # Same as "Frontend"
}
```

### Arrays

```promptscript
tags: [frontend react typescript]
patterns: ["hooks" "composition" "render props"]
numbers: [1 2 3]
```

### Objects

```promptscript
code: {
  style: "functional"
  testing: {
    required: true
    coverage: 80
  }
}
```

### Template Expressions

Write `{{name}}` where a value should go. The value comes from another file: the one which uses this
file with `@inherit` or `@use`, and gives the value in parentheses after the path.

Here `base.prs` has two parameters. `projectName` has no default, so every file which uses `base.prs`
must give it. `port` has the default `3000`, so it can be left out:

<!-- playground-link-file: base.prs -->

```promptscript
# base.prs
@meta {
  id: "template-example"
  syntax: "1.0.0"
  params: {
    projectName: string
    port: number = 3000
  }
}

@identity {
  """
  You are working on {{projectName}}.
  """
}

@context {
  project: {{projectName}}
  devServer: "http://localhost:{{port}}"
}
```

`project.prs` uses it and gives the name of the project:

```promptscript
# project.prs
@meta {
  id: "shop"
  syntax: "1.0.0"
}

@inherit ./base(projectName: "Shop")
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAENzAFYxGWKrQA6rAAIkYWDL2BTevCABNEvCSDg5maHSt5wAnuwyEtOgIwUADA6OsAvlKnSIrHDGoQsvBQA9ABGGHAwABQCwqIAcqQw1iAAyvqGIACUIC506Nh4iCBhEeL0TGwcXEV8JTBlHnIKSsYayRxkUNgwALREpOQwzqpmFlbaIHaO9sP8GNSkcFrKrKqqMSJYCXJacFh+rADmxuvM1FharACuJCG+vAC8vADM9m-Gbq7uMhqcWP6mFqrCZGEDGACazCuvHmMF4AHczgBrLyHXhsJTADbxRIuFwUYyg5yfDwsdhEAIrdbUISbZZYmmxLa4z6qdQwABuKV8HN8yRwWCwaEQQSCUGYjAwUH0e0QwCxZyweOJOQAugw-tRTPh+p16jRyrzaBA2PgbDkgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Compile `project.prs`, not `base.prs`. The result says "You are working on Shop." and has the port
`3000`.

When you compile `base.prs` alone, no file gives the values. Then `{{projectName}}` and also
`{{port}}` stay in the result as they are written. From syntax `1.6.0` you get the warning
[PS045](https://getpromptscript.dev/reference/diagnostics/index.md#ps045) for them.

A dotted name such as `{{input.name}}` is never a template variable. Template
resolution leaves it untouched, which keeps runtime slots in `@prompts` text
intact. See [`@prompts`](#prompts).

**Valid Variable Names:**

- Must start with a letter or underscore
- Can contain letters, numbers, and underscores
- Examples: `{{name}}`, `{{projectName}}`, `{{_internal}}`

**Template vs Environment Variables:**

| Syntax    | Resolved        | Purpose               |
| --------- | --------------- | --------------------- |
| `{{var}}` | At resolve time | Template parameters   |
| `${VAR}`  | At parse time   | Environment variables |

```promptscript
# Environment variable - from system at parse time
apiUrl: "${API_URL:-https://api.example.com}"

# Template variable - from @inherit params at resolve time
project: {{projectName}}
```

## Type Expressions

### Range

Numeric range constraint:

```promptscript
strictness: range(1..10)
verbosity: range(0..5) = 2
```

### Enum

String enumeration:

```promptscript
format: enum("json", "text", "markdown")
level: enum("debug", "info", "warn", "error") = "info"
```

## Comments

Single-line comments with `#`:

```promptscript
# This is a comment
@meta {
  id: "project"  # Inline comment
  syntax: "1.0.0"
}
```

Comments are not part of the compiled output. The parser keeps them next to the
AST so its `.prs` printer can write them back; see the
[parser README](https://github.com/mrwogu/promptscript/blob/main/packages/parser/README.md#printing).

## URL Imports

PromptScript supports Go-module-style bare URL imports in `@use` and `@inherit` declarations. A URL import references a Git repository directly by its host path — no registry alias required.

The host has two or more labels, so a company server with a subdomain works too: `@use git.example.com/team/standards/security`. The host starts with a letter, ends with a label of two or more letters, and cannot have a port.

### Basic URL Import

```promptscript
@meta { id: "my-project" syntax: "1.0.0" }

# Import from a public GitHub repo
@use github.com/acme/shared-standards/@fragments/security

# Import from GitLab
@use gitlab.com/myorg/prompts/@stacks/python
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdECQCeAWhrMAVjEZYZguHPYZCkmQEYKABjNaAvlNY2AxIICSZZtSyCw1ZiUFC0AVwAjKAhGQQBxCCwACSDBahg0ZhtufzgYQQBzKJwgihYSAHoMRj5CuBwMBLEFOAFWMSqxOELuTwxMvnYW9MZ-aii5G3snFzcPLx9IrAAZDECUtIzsrCh5-O9C+VdMwuUyLBbuOpKAaxa0OVw2EEs6dGw8RBAV3MCNopKyiqqYGpOGk0ju1OpxDuV1P1BlRaCAGCx2GD8A4AMr+NDkCB-bTMQS4DJEUjkDLUfysOCCHAwBIUQQAOWY7kw42YYDxVMEYmYfS6AiwEDYdF8DUErEZvniMAwUEEmEYpw6MAoKT4AmENkEogk0heOTyBWKpRg5Uq1Vq9Ua1GarRBvJ6kIGWCGIA12l0AgMOpMADYLC7WJqSBBCBBWJIsKSYDZrKxjhageqA4IWGIYJJkDIAAprRgwHDMKCp6jaeNWmQAXVdHDqocy6azObzBaLJYwgLLIErrBj3ASdQGGgF5MTmoUOuzJSbhepkv7oX5bBk0du9xAmFw+BWa3eBu21F2+zQ4LjZwuV3zrBh9CYbA4XGeqPRmOxcFx+MEhLIsHiZIpVJp9Lisy7isuyGRcjyYLYEOQptmIorikICTSrKZyKsqsaqkIwCuuIhi6qs6y7nIOx7JMR5HCc8pntctj+pqOh6J6xgUL6phLkmQYhmGeKRtGKQApazQjsmzCpvWIATrm+bTsWglNBWVbwPyrB1oIGaSY2MktvJHZdj2fYRvOQ4UjhSZjg2k7aTOhkDgudHLpY5YMGC1ByPgn7ElecIgAAbtScBDvgRi3EAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Extended Version Syntax

Append a version specifier after the import path with `@`:

```promptscript
# Exact tag
@use github.com/acme/shared-standards/@org/base@1.2.0

# Semver range (latest compatible patch)
@use github.com/acme/shared-standards/@org/base@^1.0.0

# Branch
@use github.com/acme/shared-standards/@org/base@main
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fHz4AUWJGLAUNH343ODt1Exw3ACMKXQB6DEYhDrgcDGppAFo4EU9B8TgO-mZqdQ6WjHr+dIAmHKLWPgBlGBIANxhqXjVWdTsACihseErdTCwIFth7bEYcAEoauoam1vazBIXR6MD6AyG4lG43Ek2ms3mi2WMH4AD10tlNqxirwAEJnD4-eq8Rq4AGdbq9fqDEZjDATahTGZzBZLFYkDAQVggfJ0dDYPCIECk5ptCmg8E0qF0hlMhGs5GrCgbTE0ehMNgcLhC3ZuNDkCDSWTyWy8Iikch2ageZQ4Y4wCi8AByzEqmGolWYYAUdt44mYjDcWhETzYdDEnl4rFdYlOMAwUDejAA1hoHTUhCJeIErCEUsL-mKgSCqRDaTC4czEWyUetNiA4nAEiJkuEQOksrkG7mSBBCFywlhrTAfIVfDLYYzlDngiwpGFkBEAAo3RgwHDMKBSE4TyYRAC6cQ4Yy56gXy9X68329kFcZB9HNSGY2oEAqEDY07iwzbK+6V63Y44xfN9Q2xbt8h5PkQEeQUCzJItgUpMFqUhaF6UnOUWSRFZ0RyfC1RABgWHYTgsB4Xgdj1A0jTkH07HNaIrRtXg7SGR0XTdQZPW9U1-UDYNsA-VhwwwqMY1EIYEyTVMLgoDN-GzOIIFCNsRXJYtkMlNDdynKsFVwjF60bZsknzDtjJ7PsBwUYdH3HO8piU3M5xgc8QD-NcN0AndHIfXNjyec53M8gCb107wQEPAonzuV930-Zzgh-C9-28m9nyHUDhLySDeX5XB8HUxCSxQstpUc+FsJrQROVYKhaCIjVSO1EBdX1KBDRkOjTUYy1ThYtiHWdGN3R4+i-QDIMyKEsMIxkaNKkk+NE0wFM03k3xMwCZTVIiYrASQiVUPLDDK3lHCUQ5Lk8mCJtElbNJMks4Je37VhBzsmKHLOqckp0Zh514RcPMvdKgIi-zgkC08QrB68Ib8qL7P4TL4rAr9cxS0G0oRk40eythcp5fcGDI6hHHwPrKEIhgjloYT8FSHkgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Specifier | Meaning                               |
| --------- | ------------------------------------- |
| `@1.2.0`  | Exact tag `v1.2.0` or `1.2.0`         |
| `@^1.0.0` | Latest tag matching `^1.0.0` (semver) |
| `@main`   | Tip of branch `main`                  |
| (none)    | Default branch as configured          |

### Auto-Discovery

When the imported path does not contain `.prs` files, PromptScript automatically discovers and converts native AI plugin files:

| Source File Pattern                       | Imported As        |
| ----------------------------------------- | ------------------ |
| `SKILL.md` in root or `skills/` directory | `@skills` block    |
| `.claude/agents/*.md`                     | `@agents` block    |
| `.claude/commands/*.md`                   | `@shortcuts` block |
| `.github/skills/*/SKILL.md`               | `@skills` block    |

This means you can import skills from any repository — including projects that were not authored with PromptScript:

```promptscript
@meta { id: "my-project" syntax: "1.0.0" }

# Repo has SKILL.md but no .prs files — auto-discovered
@use github.com/some-org/claude-skills/skills/tdd-workflow
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdECQCeAWhrMAVjEZYZguHPYZCkmQEYKABjNaAvlNY2AxIIBKMNM0E4McQQGUA0gEkAGUCKEjFBACMAVyxBVjcqWkFIWC9AFAJBDBjmBTEIOBYANxhqGDEbbii4GEEAcwhcKIiKFhIAejhmPgVmalq2xigssRgFOABraCg4DsmoabasMTEFAHde8bAoZlWQSzp0bDxEEHrG5taOrtHe-sHh0Ympmaf5maWV9epN7dXE+iYbA4XBODm8UTQ5AgZW0blwNSIpHINWoUVYXhwJRgFEEADlmLFMNRYswwIJ4YIxMxGFE+HosBA2HRMqxwvFYkJShgoIJMIxxhhatiKnwBMIbIJRBJpKcGjgmi0uldurcBkMoiMxnMFq8Fh81hstjsZBLtLoBAYZSYAGwWECmkgQQgQViSLComA2aysbhwASsjDUMReYCmlgjSTIGQABSGjBgOGYUBG1G0-rEgfKIAAuqaOH6XbVIzG4wmkym0xgA0GZLnWN7uKU-dQIBpGejxaxJQoZbGMPHE8mSoIm+7Wwy2Cb63tswxOO65PhEWRKDQAcVaO38EY9kA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Alias vs URL Import

Registry aliases (configured via `registries` in `promptscript.yaml`) are a shorthand for URL imports. Both resolve to the same Git fetch:

```promptscript
# With alias (configured as @company -> github.com/acme/base)
@inherit @company/@org/base

# Equivalent full URL import
@inherit github.com/acme/base/@org/base
```

See [Registry Aliases](https://getpromptscript.dev/guides/registry/index.md#registry-aliases) for alias configuration.

## Path References

Path syntax for imports and inheritance:

| Format     | Example                            | Description          |
| ---------- | ---------------------------------- | -------------------- |
| Namespaced | `@company/team`                    | Registry namespace   |
| Versioned  | `@company/team@1.0.0`              | With version         |
| Relative   | `./parent`                         | Relative path        |
| Nested     | `@company/guards/security`         | Nested path          |
| URL        | `github.com/org/repo/@path`        | Go-style URL import  |
| URL+ver    | `github.com/org/repo/@path@^1.0.0` | URL with version     |
| SSH        | `git@github.com:org/repo/@path`    | SCP-style Git import |

## Reserved Words

The following are reserved and cannot be used as identifiers:

**Literals:**

- `true`, `false`, `null`

**Type expressions (for @params):**

- `range`, `enum`

**Directives:**

- `meta`, `inherit`, `use`, `extend`, `as`

**Block names:**

- `identity`, `context`, `standards`, `restrictions`
- `knowledge`, `shortcuts`, `commands`, `guards`, `params`
- `skills`, `agents`, `local`
- `workflows`, `hooks`, `mcpServers`, `plugins`, `examples`
- `prompts`

:::note[Prompt Files]
`@prompts` holds the prompts of an application. GitHub Copilot prompt files are generated from
`@shortcuts` with `prompt: true`. Use the `@workflows` block for reusable procedures.
:::

## Keys Reserved for Source Positions

`file`, `line`, `column` and `offset` under a field named `loc` are reserved for
source positions. The parser reports an error when one of them is written:

- in the object value of a `loc` field, at any depth
- through an `@extend` or `@override` path, such as `@extend standards.a.loc { file: "x" }`
  or `@override standards.a.loc.line { 1 }`
- in an object passed as a template argument or used as a parameter default

The same applies to a `loc` key in a `default` of `params`, `inputs` or `outputs` in
`SKILL.md` frontmatter.

`loc` itself is an ordinary field name, so `loc: "Warsaw"` and `loc: { city: "Warsaw" }`
are allowed. If a file already uses one of the reserved keys under `loc`, rename the key
or the `loc` field.

## File Extensions

| Extension       | Description                       |
| --------------- | --------------------------------- |
| `.prs`          | PromptScript source file          |
| `.promptscript` | Alternative extension (supported) |

## Known Issues & Gotchas

### Multiline Strings in Objects

Multiline strings (`"""..."""`) cannot be used as "loose" content inside an object with curly braces. They must always be assigned to a key.

**❌ Invalid:**

````promptscript
@standards {
  diagrams: {
    format: "Mermaid"
    types: [flowchart sequence]
    """
    Example:
    ```mermaid
    flowchart LR
      A[Input] --> B[Process] --> C[Output]
    ```
    """
  }
}
````

This will cause a parse error:

```
Expected "}" but found ...
```

**✅ Valid - assign to a key:**

````promptscript
@standards {
  diagrams: {
    format: "Mermaid"
    types: [flowchart sequence]
    example: """
      ```mermaid
      flowchart LR
        A[Input] --> B[Process] --> C[Output]
      ```
    """
  }
}
````

**✅ Valid - use at block level:**

```promptscript
@knowledge {
  """
  Multiline content works directly in blocks
  without needing a key assignment.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34Aa1YLWHF1O0CrcJBYhrqAWTcoLGgIVjsWdk4sXnNmahLlcQhqGEYsKEdrXgAjKGZGUbjzExx3Ae7pLvUxXhKYOYw4OAh1Vi0sCjjGvPyQfIBdBn7qR3wiUnIYKloIAYADcYLQIGx8KlnkA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

:::tip[Rule of Thumb]
Inside `{ }` braces, everything needs a key. Multiline strings without keys only work directly inside blocks like `@identity { ... }` or `@knowledge { ... }`.
:::

## Environment Variable Interpolation

String values can reference environment variables for dynamic configuration:

```promptscript
@context {
  api-endpoint: "${API_ENDPOINT}"
  environment: "${NODE_ENV:-development}"
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34WdiIsXkCrMTQIAFpOcTRmCHYUkAASYABBAAUASQB9AFEAOQARXoB5ftGAFUKQOM4ANwhXVi0sdq7RqfHhkdGANUQ6qRWYKGY0LcWffJB8gF0GTixqR3wiUnIYKloIAYl1oEDY+FSTyAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Syntax

| Pattern           | Description                         |
| ----------------- | ----------------------------------- |
| `${VAR}`          | Substitute with variable value      |
| `${VAR:-default}` | Substitute with variable or default |

Syntax `1.5.0` accepts a reference without quotes wherever a value is expected,
which keeps single-variable fields readable:

```promptscript
@meta {
  id: "unquoted-env-vars"
  syntax: "1.5.0"
}

@context {
  environment: ${NODE_ENV:-development}
  regions: [${PRIMARY_REGION:-us-east-1}, "eu-west-1"]
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgArqwCOC5hykBaTgDdNOjLXliJcAJ7sMhWfICMFAKwUADMdYBfMWO4t2RLMImgroQ1Gx87LIAJMAAcgDyACIAogD6ybEAaoiaUjA6MFDMaBFYnuKC1DAA5hBscLLIMQAKAEoAkgCyAIKtAJqprckA4u3xsTkKcNoYcFiatu50cgQKmgDu8PO28gC6Yu4g7rsMnFjUZvhEpOQwVLQgDAW0daz4tkdAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The value is always a string. Quote the reference when the field mixes it with
other text.

### Examples

```promptscript
@meta {
  id: "env-vars-example"
  syntax: "1.0.0"
}

@context {
  project: "My App - ${PROJECT_NAME:-default}"

  """
  Running in ${NODE_ENV:-development} mode.
  API Key: ${API_KEY}
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEFWANwC0ijLWVFS5GPLES4AT3YZCs+QEYKABht7WAXzFjuLdkSzD9gmswBWMIxY5iAAsoaCAIJoaILKggAkwAAKAEoA8gBSAKIAwgAqAPoAcpGh2YjKUjBgGACuUFhOIM7ici0d3ql1rKwQrADmkuJJxekAItmF2cUAapXVijBQzGh87A6CJMzVFN6RyQCSggDSMIaySQeHhSfZAJpObXqdjiAOALoMnFjUhvhaMiUGj0EBLWgQNj4CzvIA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

:::caution[Missing Variables]
If a variable is not set and no default is provided:
:::

    - An empty string is substituted
    - A warning is logged to the console

    This follows Linux shell behavior for unset variables.

:::tip[Best Practices]

1. **Always provide defaults** for non-sensitive values
2. **Never commit secrets** - use environment variables for API keys
3. **Document required variables** in your project README
   :::

## Generated Section Headers

Syntax `1.5.0` lets source files override human-readable section titles without
forking a formatter. Place contextual `@header` directives directly inside a
registered owner block:

```promptscript
@meta {
  id: "localized-project"
  syntax: "1.5.0"
}

@standards {
  @header "Coding Rules"
  @header git-commits "Commit Rules"
  @header documentation "Dokumentacja zespołu"

  code: ["Use strict TypeScript"]
  git: { format: "conventional" }
  documentation: { verifyAfter: true }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgozRhigQAXjCkBaGswBWMRlnliJcAJ7sMhWfICMFAKwUADCdYBfMWO5wBrKQxqKThhU0FuHBgMKRhqORAAYWYpCFYAc0EAJQBXWDh3CUjo2Pj0iCwtFhISCtD5ZJqK7Lz4QoiomLjBKSUcvissCDYEgBFmAGt+zgFGPSENODRmQCFAHPdwlljZZHkAVTgYQT9qCCNBABVzNBgAZUZTtGMQAF1w8qxZYEEwZmoSbC2JhsABuM2GrBU8kEXnEPT6AwEQzYX0EYNOYHMAEEwBxqLIsNQckdYR4QB4XgwZtRzPgiKRyDAqLQQAx0XAIfg7OSgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

- `@header "Title"` names the block's primary generated section.
- `@header <section-key> "Title"` names a derived section.
- Titles must be non-empty, single-line strings.
- Canonical section keys use kebab-case.
- Source overrides take precedence over formatter configuration and target defaults.
- Overrides change only human-readable titles. Filenames, frontmatter properties,
  XML tags, and structured JSON, TOML, or YAML keys stay unchanged.
- Ordinary `header` and `headers` fields remain domain data, including nested HTTP
  headers in `@mcpServers`.

| Section key           | Primary owner   | Fallback owners           | Keyless `@header` owner   |
| --------------------- | --------------- | ------------------------- | ------------------------- |
| `project`             | `@identity`     | `@context`                | `@identity`               |
| `tech-stack`          | `@context`      | `@standards`              | -                         |
| `architecture`        | `@context`      | -                         | -                         |
| `context`             | `@context`      | -                         | `@context`                |
| `code-standards`      | `@standards`    | -                         | `@standards`              |
| `git-commits`         | `@standards`    | -                         | -                         |
| `configuration-files` | `@standards`    | -                         | -                         |
| `commands`            | `@shortcuts`    | `@commands`, `@knowledge` | `@shortcuts`, `@commands` |
| `post-work`           | `@knowledge`    | -                         | -                         |
| `documentation`       | `@standards`    | -                         | -                         |
| `diagrams`            | `@standards`    | -                         | -                         |
| `knowledge`           | `@knowledge`    | -                         | `@knowledge`              |
| `restrictions`        | `@restrictions` | -                         | `@restrictions`           |
| `examples`            | `@examples`     | -                         | `@examples`               |

For registered text-only primary owners, syntax `1.5.0` also recognizes an
initial `## Heading` as a compatibility fallback:

```promptscript
@identity {
  """
  ## Project Instructions
  Follow repository conventions.
  """
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34IKXYTR15Aq3CQWLqa7j4ABVcAKxhGLF4ASVY4LGo3Log2ODiAMWYoKAteahg0ZjgTZmpKllYAN04sUf6KOPq8-JB8gF0GXfX8IlJyGCpaEAYd2n38VLOgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The formatter emits that heading once and preserves the remaining body. Explicit
`@header` metadata always wins over this fallback: with a keyless `@header` in the
same block, the initial `## Heading` stays in the body as ordinary text. Syntax
`1.4.x` and earlier keep the heading as ordinary body text, so existing output
remains unchanged.

Headings in the `@context` body are shifted below the generated `##` sections.
All of them move by the same number of levels, so `## A`, `### A.1`, `## B`
becomes `### A`, `#### A.1`, `### B`. A body that already starts at `###` or
deeper is kept as written.

## Hook Target Executable Overrides

An `@hooks` target override supports `event`, `command`, `script`, `matcher`,
`timeoutMs`, `statusMessage`, `continueOnFailure`, `enabled`, and `cwd`. A
target may define either `command` or `script` to replace the base executable
for that target. It inherits the base executable when neither field is present,
and PS034 rejects overrides that define both.

Replacement executables use the same command interpolation, script path,
interpreter, and argument validation as base executables. Enabled target
scripts are included in Node and browser compiler resource validation.
Disabled target overrides emit no hook and do not require their script
resource.

## Terminal Command Hook Portability

`pre-terminal-command` supplies deterministic native defaults for terminal
policy: Factory `Execute`, Claude and Codex `Bash`, Windsurf
`pre_run_command`, Cursor `Shell|run_terminal_cmd`, Gemini `run_shell_command`, and
VS Code `run_in_terminal`. Set `targets.<name>.matcher` to replace a native tool
name. Cursor, Gemini, and VS Code emit `PS4002` because their coverage is best
effort. GitHub Copilot CLI/cloud and Grok omit the event with `PS4002` because
their repository hook contracts do not guarantee terminal interception.

## Hook Project Root Failure

Environment-root and Git-root wrappers exit non-zero before an interpreter or
command runs when they cannot resolve a non-empty project root. Native-cwd and
workspace-cwd targets retain host-provided cwd fields and report `PS4002`
because PromptScript cannot independently verify the host cwd. No target
wrapper falls back to the process working directory.

## Canonical Block Shape Reference

See [Block Shapes](https://getpromptscript.dev/reference/block-shapes/index.md) for the canonical shape, compatibility
forms, merge rules, diagnostics, and formatter behavior of every built-in
block.

## Atomic Replacement with @override

Syntax `1.5.0` adds `@override` for replacing a complete existing target:

```text
@standards {
  testing: ["Use Jest", "Use Mocha"]
  tooling: { runner: "jest" coverage: 80 }
}

@override standards.testing {
  ["Use Vitest"]
}

@override standards.tooling.runner {
  "vitest"
}

@extend standards {
  testing: ["Require coverage"]
}
```

`@override standards.testing` replaces the complete array. The later `@extend`
then adds to that replacement. A root override replaces the complete block body:

```text
@override standards {
  testing: ["Use Vitest"]
}
```

Root replacements accept regular text, object, array, or mixed block bodies.
Nested replacements also accept standalone object, string, number, boolean, and
`null` values. Over a list, a body with nothing but dash entries is the new list:
`@override standards.testing { - "Use Vitest" }` writes `["Use Vitest"]`. Over any other
value, such entries are an object with the field `items`. The complete target path must
already exist when the operation runs. Missing targets and traversal through scalar values
are errors.

Operations use declaration order in syntax `1.5.0`. This includes `@inherit`,
top-level `@use`, local blocks, `@extend`, and `@override`. An `@override` used
with an older declared syntax also uses declaration order so replacement remains
deterministic, while PS018 requests a syntax upgrade.

Resolver derives operation mode from the complete reachable composition graph.
Inherited files, top-level imports, and inline composed skills can enable
declaration order for a lower-version entry file. Such mixed-version graphs
remain valid, while PS018 reports the ordered-operation requirement. Graphs
without ordered sources retain legacy phase ordering.

Use the forms according to intent:

| Form        | Behavior                                                       |
| ----------- | -------------------------------------------------------------- |
| `@extend`   | Add or merge content using the target shape's merge policy.    |
| `field!`    | Compatibility replacement for one direct regular extend field. |
| `@override` | Replace one complete existing block or nested target value.    |

`@override` cannot change or remove sealed skill properties. `@override { ... }`
without a target remains a legal custom block named `override`.

This complete example exercises root and nested replacement shapes:

```promptscript
@meta { id: "override-shapes" syntax: "1.5.0" }

@identity { """Old identity""" }
@restrictions { - "Old restriction" }
@standards {
  testing: ["Use Jest"]
  config: { enabled: true retries: 1 }
}

@override identity { "New identity" }
@override restrictions { ["No unsafe casts"] }
@override standards {
  """Required engineering rules."""
  testing: ["Use Vitest"]
  config: { enabled: true retries: 1 }
  - "Document failures"
}
@override standards.config.enabled { false }
@override standards.config.retries { 3 }
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEMwBuMatXEwAtHBwY08GYLgBPdhkKSZARgoBWCgAZdAXymsn3FewhZ9w6SBkyA8lBiomKcWB76fr4ggo6s3NTwWMqM4Wxw3qo+gcGJcMkQqRBsDi75GKxiGNRiGcBOgoIc+RCsAOaSyDIAqnAwggBSSTIAug2CLKyQHd6cGABGsBJN1ACu-YkF8JJmsU5xLvKKyqEhYRHeMgByMADuZ+6epfFHSiqCeQVF6d5dIFfMQSrVhwDBgfqMDD5OCjPYvBRvU7lSrVWrCcZRGQAJRgAEdVhBEsFOG1WjBFK02h9VrA4BRMb5WI1muF2p0en1BAA1DzDEBjJkTNjTSQiOaLGDLZLrD78ZTbQS7OKNLIyAAizEYqz47EEYAw0FWeT8rDi3FeJ36yKqNTpk2mFHFS28+qgnLNFve1tRduFEDaFE28rqggAzLEQPYRgwwtR9PgiKRyDAqLQQAwEXBiqx8GZI0A" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### AST compatibility timeline

The compiler and validator use `CanonicalProgram` as their internal contract.
Resolver results expose `canonicalAst` as the primary representation and retain
`ast` for legacy integrations. Formatter implementations can opt into
`formatCanonical()`; legacy formatters receive one detached projection through
`toLegacyProgram()`.

`ResolvedAST` now always includes `canonicalAst`: successful resolutions carry a
`CanonicalProgram`, while failed resolutions carry `null`. Integrations that
construct `ResolvedAST` values must provide this field.

During the remaining 1.x compatibility window, integrations should migrate
from `Program` to `CanonicalProgram`. A future major release may remove
legacy-only entry points after the formatter and integration ecosystem has
migrated.