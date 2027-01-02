# Skill Composition

Skill composition lets you build complex skills from multiple sub-skill files. Each sub-skill is a standard `.prs` file that can be independently tested, compiled, and owned by different teams.

:::tip[Try it interactively]
Open the [**Skill Composition** example in the PromptScript Playground](https://getpromptscript.dev/playground/?e=skill-composition) to experiment with the multi-file ops/triage/code-fix layout described below without leaving your browser.
:::

Use `@use` directives inside a `@skills` block to import sub-skills as ordered phases:

```promptscript
@meta {
  id: "ops"
  syntax: "1.1.0"
}

@skills {
  ops: {
    description: "Production triage for cloud services"
    content: """
      You are a production triage orchestrator. Follow the phases below
      in order. Switch between manual and cron mode based on context.
    """
  }
  @use ./phases/health-scan
  @use ./phases/triage(severity: "critical")
  @use ./phases/code-fix as autofix
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhmaOPLES4AT3YZCs+QEYKBgAwrWAXzFjucANbQocYasGK4s0eImCp8RtQhoWBBsuiAACtTMUgCujEFsglj+GADmMIJgzNSCjFDM0VKCcDDUAG4QjPCmXjlsHOyhKiDONQCa+YIY1OlCNFGx8eJJEKnpWYw48EnYWRSCAGLMUHkA7omTgmg4GMWOAEYwqy1eEOJZPtRzAMorEFgTggdYKzCcgiQYrNEYUJ2shX4EiQouk9jsYIUEix2EQsBRjk1qoILJ5uNFioIKAB6LbguBYyY-XAAWjgjE+zjRGOxuN2WOGowAFMVSiU7upQn47hUfvIAJSU9HpGnbOksHzEyCETqODDRLDMKViMwgMx0dDYPCIEC0+AEmBEnCk8msKi0EAMaH1LA8PgCYSSGRyECEqAkskUkBFTQCHTOgzGeTIyysbg2VjMFawKRpJyeRHNTwACQNbpwOUmjBsgk4UjQzFOWDczmJgn1hoyWUESYAKjWwkUSuVKspPKWsd0MFJ1JXsgBpaIHaisfjwQSdqSneCtiTtu3+RiOTLZCLMO2TdFFPwYNCnFLOBPKkPWOzLRweCSu90m9zHHxk-yBYKsUIAJWi4gAsgBhBtX9MTDAWaOKcmxdD8sBQEiEgQZGEI1swSxuIIyDyCQjBoAA+phwKsHcWR7thgFZphGHRPIdDOuhWE4Ww+H+KwKREZmNg4TAwLUOo8gALrHFanBYI0zSJjUEjvuIEGCP+GZATYIHiJg1AQYccyvjA+bUFgRRJAM0TdIUkD-HuM6ibcuCNmUFTpKwpAwJRcACFg6KUZ8hTdHA+asBiQR8PCngSIengoiqaoarg+C6viDJpGa9BMHUAm2vwQgXo6oTRTASIaFofr6IYFAmCJYFKSQyHAI2rL+FgHLaQxKSCAAvM6EFBsFx7ucMcTPueJbOgAcjAlU5h6UDYOkZk4PkWmDdInCVBkkQkJ0WmwDsWkAEySP86m5gJMnAUipbyANQ25DscAQGAPYsmy1VSRAKSTNkuCfMIwA3VV6hmGY6zuZNUBSKYKJWLY9g9Z4GW3v53i+I+gyhN+o1wBdV1-IUKSRNEaBSam5mGZOjH7Ndg23VxRUSPxDTOoi0MSIj52XT2kn48ZcwAOKY9jezE5ZlSUbgbzcxVpN+aJggAPKsFAPanLkBTpCzhPLS42QYHszCsm9H3st9giwKyUCi14gUSMFqrqjqmoRaKerijAkoQIQsUWvFMJcNqvDJQ60iciCDuEEG2W+qEAYFa17VTAugzg7O-Uk9kaDoumk7dHE0uJMw7wYKBexKawEyHXHQ3ApOqOQLAjhTRdPjrD0YBgEBHCFMUvPpCnjdZGTR6sCDp4OHGFN+1KUM1PeXJPiEzoADLMOSHC1D4lF+Aa8+558EyUSsVUK47S+dvPYSvtBnTLHBUgIUhsioSAaldhRzoAKKTlg9-yAAQjsOCvyAHPqTxfEJSpibUSixsgGgeFyII5JfiKxSIgY4EgDCCBnnPdIAtxyHEGp8LScB8jUHmnbBBgh1pzG-PvHoGQV56VBHnAutNBAAGY5gAEE0DkB7OgpU9CAAsqkPyJCmCZGoABWUh5DOibGiMsDBABHaIUxBATVrhkU4BN6o7FqDCQgL9obALNmYbiDABKcXwEQUg5AYDOwYJVC6bB8B6FVEAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The resolver flattens all sub-skills into a single skill with labeled phase sections, unioned `allowedTools`, concatenated references, and `composedFrom` metadata tracking provenance.

## Why Composition?

Without composition, complex enterprise skills live in a single file that grows unwieldy. Composition solves this:

- **Modular phases** — each phase has its own instructions, context, restrictions, and tools
- **Independent testing** — compile and validate each sub-skill on its own
- **Team ownership** — different teams own different phases
- **Reuse** — share phases across multiple parent skills
- **Security boundaries** — each phase declares only the tools it needs

## Writing Sub-Skills

A sub-skill is a standard `.prs` file with a `@skills` block. It can also include context blocks (`@knowledge`, `@restrictions`, `@standards`) that get composed into the parent.

### Minimal Sub-Skill

```promptscript
# phases/health-scan.prs
@meta {
  id: "health-scan"
  syntax: "1.1.0"
}

@skills {
  health-scan: {
    description: "Run MCP health checks in parallel"
    allowedTools: ["mcp__monitoring__check_cpu", "mcp__monitoring__check_memory"]
    content: """
      Run all health checks in parallel. Report structured findings.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEaODHHgB6HDAxRcAWjiMMrKrQA6rAAIkYWDL2CrevCABNEvZSHGSZchef284AT3YZCp8wEYKXgAx3WAL6qqmpwANbQUHC69pZSOLLyrKZ6rAYGRvCM1BBoWBBs7iAASgCuaQCyAMIACrxxuLyM4oxh0RBpmNSSsFD+6bw9zADuMEYAKszMUabI5iSMaAD6SyRsEFjMOawA5ivNMK1Li6XmdGYgC8ur65vbe8ctYaswa9SO5gC69gYs7JxYIp2EA-dJlNI9eoSeJNJ7tToYbpQXoUXjFGBoLZYBxYailRhYUrUMa8SCsIwdHZwCig4H9XhBQIgAKfBgA974IikcgwJT0EAANxgtAKrHwHmZQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Sub-Skill with Context Blocks

The value of `{{severity}}` comes from the parent, for example
`@use ./phases/triage(severity: "critical")`. See the [full example](#full-example).

<!-- playground-link-skip -->

```promptscript
# phases/triage.prs
@meta {
  id: "triage"
  syntax: "1.1.0"
  params: {
    severity: string = "all"
  }
}

@knowledge {
  thresholds: {
    cpu_critical: 90
    memory_critical: 95
    error_rate_critical: 10
  }
}

@restrictions {
  - "Never escalate without evidence from at least 2 independent checks"
  - "Never classify severity higher than {{severity}} threshold"
}

@skills {
  triage: {
    description: "Classify and group health findings by severity"
    content: """
      Classify all findings. Group by service, then by severity.
      Only include findings at or above {{severity}} level.
    """
  }
}
```

When this sub-skill is composed, its `@knowledge` and `@restrictions` appear under the phase's section header in the flattened output.
Each entry of a list is a line of its own, and a list or a map in a field is one line, for example `- cpu: 80, 90`.

## `@use` Syntax Inside Skills

All existing `@use` features work inside skill blocks:

<!-- playground-link-skip -->

```promptscript
@skills {
  ops: {
    description: "Production operations"
  }

  # Relative path
  @use ./phases/health-scan

  # With parameters
  @use ./phases/triage(severity: "critical")

  # With alias (determines phase name)
  @use ./phases/code-fix as autofix

  # Registry path
  @use @shared/phases/monitoring
}
```

Params passed to a composed phase are bound against the `params` declared in the phase's `@meta`. Declared defaults apply when an argument is omitted, and `{{name}}` is replaced in the phase's skill content, `@restrictions`, `@knowledge` and `@standards`. When the skill of the phase has a `SKILL.md`, its body takes only the parameters which the `SKILL.md` declares, see [Parameter Definitions](https://getpromptscript.dev/reference/language/index.md#parameter-definitions). An unknown argument, a value of the wrong type, or a required param with no default and no argument is a compile error.

## Which Skills Get the Phases

The phases go into each skill that the same `@skills` block names. An inherited or imported skill that
the block does not name does not change.

To add phases to an inherited skill, name it in the block:

<!-- playground-link-skip -->

```promptscript
@inherit @company/base

@skills {
  review: {}
  @use ./phases/security-check
}
```

The `@inherit` can be above or below the block. In both cases the phases follow the content of the
inherited skill.

A skill from a top-level `@use ./base` can be named only in syntax `1.5.0` or later, in a block below
the `@use`. In other cases the two skills with one name are an error.

When the text of the skill comes from a `SKILL.md`, the phases follow its body. A `SKILL.md` which
replaces an imported skill can also have the whole text of that skill with its phases. Then these
phases are not added again.

`prs compile` stops when it would write the phases into the `SKILL.md` they were added to. This can happen
for a skill in `.agents/skills`, when a target such as Codex writes its skills there too. Move the whole
skill folder to `.promptscript/skills/<name>`. When a target's `skillBaseDir` is `.promptscript/skills`,
change it too.

An inline `@use` in a block that names no skill has no effect, and the compiler prints a warning. A
skill that is only a text, such as `review: "Review the code"`, gets no phases and a warning too. Write
the text in its `content`.

An inline `@use` in `@extend skills` adds the phases to every skill of the extended block, also to the
ones that the `@extend` does not name.

To add phases to one skill only, write the `@use` in the `@extend` of that skill:

```promptscript
@inherit @company/base

@extend skills.review {
  @use ./phases/security-check
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34IVhwYahMBXUxWRwB6ACMMOBgi3yIOT1kAa2goOApqGAA3CBhzXkCrATdW3gp6tBwW+HrWxjdKrEcAWkZyxh6ffJB8unRsPEQQfhqMOqbVqloQBhZ2TiweXgBlNzQ5HGMjkCnKvCIpHIdmoHmU5WGFF4ADlmFh7BhqOjmGAwXZxMxNloRFgIGw6GJuqw0WJeMMMFAMUcNDAKMUhCIpnEIKFwrd7o9mq08sE4AkRMk+eksrkQHESBBCKUwlhYW0CsU4CJPJjxMppsEWFIwsgIgAFKAYRgwHDMKBSaiybXiXURAC6cQ4WtK6hN5st1tt9oqToeLuo3hAHo1vmGWsqjFJbH1cV2fItVptdoddPgqogibJrDyp3Ol1w+GWqzg6xgm22ewOdZ6L3oTDYXW+Nz4-0BUGBsnktghUWhdLhvARrJRNMwWMMuOHBKJX2wRYpYd41PRonpjMwzPUrPZ-i5Mx5KRAVdaNY2WxMjcOxzlMzFiUlaUyORFvAVStYKpqicmrOrqKYzEaMB+iAGaBtmIZamGrpRp6eY+tBsFZsGjqITqEbusBsZ5gmSasOBwRpv6mZBjmcb5oWbAlmcboMF81COPgkLRKyNBtiMFRwEW+CpGcQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The phases follow the content that the skill has after the `@extend`. This also works for a skill with a
`SKILL.md`. The compiler prints a warning when the `@use` has no effect: in the path of a field, such as
`@extend skills.review.metadata`, and for a skill that is only a text.

When there is no skill with this name, the `@extend` creates one with the phases as its content. The CLI
prints a warning.

## How Composition Works

### Phase Ordering

Phases are resolved in declaration order (top to bottom). This order is deterministic and reflected in both the flattened content and the `composedFrom` metadata.

### Content Flattening

The resolver produces a single skill by concatenating:

```
[Parent content - orchestration instructions]

---

## Phase 1: health-scan

### Knowledge
[content from @knowledge block]

### Restrictions
[items from @restrictions block]

### Instructions
[content from skill definition]

---

## Phase 2: triage
...

---

## Phase 3: autofix
...
```

Phase names come from the alias (if `@use ... as alias`) or the skill name from the sub-skill file.

Each phase includes a `<!-- composed-from: path/to/file.prs -->` comment. The path is relative to
the project root and uses `/` separators, so two phases named `check.prs` in different folders get
different comments. A source outside the project root is shown by file name only. Absolute paths
never enter the skill text. Full source paths remain in the internal `composedFrom` metadata for
diagnostics and provenance.

A finding of `prs validate` in the text of a phase names the file and the line where the text is
written.

### Property Merging

| Property       | Strategy    | Details                                           |
| -------------- | ----------- | ------------------------------------------------- |
| `content`      | Append      | Each phase becomes a labeled section              |
| `description`  | Parent wins | Parent description is authoritative               |
| `allowedTools` | Union       | Tools from all phases combined, deduplicated      |
| `references`   | Concat      | All phase references concatenated with parent's   |
| `requires`     | Concat      | All phase requirements concatenated, deduplicated |
| `inputs`       | First phase | Phase 1 inputs become parent inputs (entry point) |
| `outputs`      | Last phase  | Last phase outputs become parent outputs (exit)   |
| `trigger`      | Parent wins | Only parent defines trigger                       |
| `onlyFor`      | Same list   | A phase with another list than its parent fails   |

A path in `references` of a phase is relative to the file of the phase. The file is copied to the same
path in the folder of the parent skill, also when the phase is a `SKILL.md`. Two phases can both list
`./notes.md` only when the two files are the same. Otherwise compilation stops with an error which names
both files. Rename one of them, or put it into another folder. Files of a phase which are not in its
`references` are not copied.

When the skill which gets the phases has a `SKILL.md`, the tools and the references of the file come
first, then the ones of the phases. When a `.prs` file gives this skill `allowedTools`, they are used in
place of the tools of the file. An entry over an inherited skill, or over one from a `@use`, adds to its list. Use
`@extend` or `@override` to replace it. An `@extend` with a `!` item, such as `allowedTools: ["!Bash"]`,
only removes that tool. The output has the same tools as the resolved skill.

### Context Block Extraction

| Block           | Behavior                                       |
| --------------- | ---------------------------------------------- |
| `@knowledge`    | Appended under phase section header            |
| `@restrictions` | Appended under phase section header            |
| `@standards`    | Appended under phase section header            |
| `@context`      | Merged into parent `@context`                  |
| `@identity`     | Ignored — parent defines identity              |
| `@guards`       | Ignored — guards operate at project level      |
| `@shortcuts`    | Ignored — shortcuts are UI-level               |
| `@agents`       | Ignored — agents are separate from composition |

A block with a text and fields is appended as its text, followed by a list with its fields. Dash
entries next to them are listed as `items`.

## Sub-Skill Selection

When a sub-skill file contains multiple skill definitions, the resolver picks:

1. **Exact name match** — filename (without extension) matches a skill name
2. **First skill** — no name match, use the first defined skill
3. **Error** — empty or missing `@skills` block

## Limits

- **Nesting depth:** maximum 3 levels of composition
- **Content size:** maximum 256 KB per composed skill, with the body of its `SKILL.md`
- **Circular imports:** detected and reported as errors

## Validation

The validator rule **PS027** checks composed skills for:

- Sub-skill references that can't be resolved
- Missing `@skills` blocks in referenced files
- Nesting depth violations

Run validation with:

```bash
prs validate --strict
```

## Full Example

### Project Structure

```
.promptscript/
  project.prs
  skills/
    ops.prs
    phases/
      health-scan.prs
      triage.prs
      code-fix.prs
```

### Parent Skill (`ops.prs`)

```promptscript
@meta {
  id: "ops"
  syntax: "1.1.0"
}

@skills {
  ops: {
    description: "Production triage for cloud services"
    userInvocable: true
    content: """
      You are a production triage orchestrator.

      Follow the phases below in order:
      1. Run health checks across all services
      2. Triage and classify findings
      3. Apply automated fixes where safe

      Switch between manual (interactive) and cron (unattended) mode
      based on context.
    """
  }
  @use ./phases/health-scan
  @use ./phases/triage(severity: "critical")
  @use ./phases/code-fix as autofix
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEhmaOPLES4AT3YZCs+QEYKBgAwrWAXzFjucANbQocYasGK4s0eImCp8RtQhoWBBsuiAACtTMUgCujEFsglj+GADmMIJgzNSCjFDM0VKCcDDUAG4QjPCmXoLRxdQAkqylzIwYAEawsknRMM4SLOycWKEqIP1eAJr5ghjU6UI0UbHx4kkQqelZjDjwSdhZFJaeNQBizFB5AO6Ju4JoOBjFju0w15LiWT7UiBMSBoIAErRcS7DBQXA5XaMGyODB+ZhwOGXIolcqVZQnLwAJgoggAKsk0rNWIVck84BAwOoMhBSXSUpiahIAMx4gCCaHINIw0SwzBI2BghUghHggiuu3mRQwYD6rD+ggAylcIFgdoJXlgrjBOIJBaxouDBAAKOkcajwoKlGAAShJZMi4hNIOwHFJwvtJCi8uZmqewpc4kGHEIWCOWLG1UEFk83Dq6QoAHoHgG4EmwRCcABaOBtBVxhOCZOp55J9abE3FG3+LDqUJ+NUVcHyW3OePFYspx5llg+bOi2ZwvnMUViMwgMx0dDYPCIECl+AZmDg3C5-NUWggBgh4Y8PgCYSSGRyECZtd5jAKkBFTQCHSngzGeQx47cGysZhXWBSYkeCRRuMngABIrlmUIwDCgicFIaDMOabjONmgjLquOAZFkgjAfi+JhKiZQVFUnjIUm8wYFINKZNkADS0SvNQrD8OKZFSHS8BMoIJEHv4jCOFRggRAK-C7HURR+BgaAMs4gHjm+tj2I4-6COeOaXqw7gTD4eb+IEwTqaewLiAAsgAwnhKkQTCjh0vcczgrAUDRhI9lfsK+LMBcbiCMg8gkIwaAAPoBd6rBqlkDJBTskE2AF-nRPIdCnn5gXBWwYX+KwKSRdCMV8N61DqPIAC6Ey7uwozjEBfqGbMKIWVFVkfLZlqXG8eKAjAcHUFgRQ9HE0TzCKdKsZlHE1KqkL1Oi6SsKQMCJXAAhYHUiVXoU8xwHBrCdkEfARjUMmeLGE5TjOuD4Iu6YVmkm70EwbDulg+78EISnSKE119FVt5aA++iGBQJjfZglokF5wCojWar1r1GUpIIAC8p72S+x1vht6xxHpilIaeAByMA1tBl5QEKEpqjg+Q9YT0icJUGSRCQsw9bATw9diHw+GgMHDJZsLRsh8gE0T5JIlSNLViU0PKRAKRSrcV7CMAku1uoZhmLcG2U1AUimLGVjyZcOOeJ9GlYlpja6SEp4maTYvUg6ggpJE0RoMpYGQpA9KjZqEuE1LdZOTkD3DBVQcSLbFLi7VUC0t7jJ4gA4i7bvtH7BGVIluB6mnkMB+o+3MgA8qwUA0nSuQFOkXsjYyzMuNkHTMDaSsq9D6uCLANpQIXAGVdGx2TtOC6zhdPZLn2MADhAhC3du91DFw868C9R7vaek-T4QL4aL9oRPoDqPo3sPGrMbEiCyAwslPcdToax8xxGXiTMPqGA2e0lqsDsAv4-72TelYg7SAsBHBU0pD4W4CwwByjiIGKahFvAQEfvyAqes5J2CNk4Twm9RRmxqBbHSqxQgABlWhk0nolPwK4OCai-jsRKVxazVxnlQsitCwiAiDi5HUUh3KeVkD5EAHVyIJVPAAUVYlgMR8gABCTwcAyJAMnTqxVSoh3KqeKMWIJDnGyCuDUjYghtFjjXBkvwdGCABGQtotDs6CHmF3K8PU4D5GoPTSeipcSCBMuwhYGQaEDXSJ-K8P9LFskEJybkUDaTb0sQAFnaiCRIewxpeAAKx4l8TQ-xaBogonmAAR16ItcmkJ7FmMykOYOQwwwTEOhIQeZgioMGGAVfARBSDkBgHPBgNZKRsHwHoScQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Sub-Skills

**`phases/health-scan.prs`** — runs health checks with dedicated MCP tools:

<!-- playground-link-file: phases/health-scan.prs -->

```promptscript
@meta { id: "health-scan" syntax: "1.1.0" }

@knowledge {
  """
  Health check endpoints:
  - /health for HTTP services
  - /ready for Kubernetes readiness
  - /metrics for Prometheus scraping
  """
}

@skills {
  health-scan: {
    description: "Run MCP health checks in parallel"
    allowedTools: ["mcp__monitoring__check_cpu", "mcp__monitoring__check_memory"]
    content: """
      Run all health checks in parallel. Report structured findings
      with service name, status, and response time.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEDhgYouALRxGGVjMFwAnuwyFJMgIwUTABk0BfKRtbcA1q2YB3WGIDmMYTcHSQMgNZfAAl5RRxBRjlGe0FOMTRmCHY4RB9BJUEAejkFXEEwZmpBYIAVUoAFLRhqADcIRnh0zKzqeTFtAqLBAGkAVwAjGtZ+eEE2jDFk+Dhm7L4saga4LuKK6mYFuT6V1WoMNGT3dID-f1ZrW244e2goFeB03PCVNVZJR6DfQTF4RiW0FgIGxDCAAEp9IIAWQAwlVnvkojAYitkoJMPsoLAoIFvoIFFAXDAxKVmMx7pJkDISIw0AB9OkkNgQLBFI4MpExOm0voyOh+Gn0xnM1lLVjuDnReyMmBM6jaGQAXXSvhY7E4WFBpxV3whQQJggREU59lRQQxBJgUAogjBMES1CwWkWfUYWD6bTEBWSU3Fsy+eOcLIicBq9UaglYpBg-LgAndcH56i9bTgiVYocEQL4FB12vOvkulhAlkVDA18vwRFI5BgVFoIAYtRqcGBrHwRhLQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

**`phases/triage.prs`** — classifies findings with parameterized severity:

<!-- playground-link-file: phases/triage.prs -->

```promptscript
@meta {
  id: "triage"
  syntax: "1.1.0"
  params: { severity: string = "all" }
}

@restrictions {
  - "Never escalate without evidence from at least 2 independent checks"
  - "Never classify severity higher than {{severity}} threshold"
}

@skills {
  triage: {
    description: "Classify and group health findings by severity"
    content: """
      Classify all findings. Group by service, then by severity.
      Only include findings at or above {{severity}} level.
    """
  }
}
```

**`phases/code-fix.prs`** — applies automated fixes with restricted tools:

<!-- playground-link-file: phases/code-fix.prs -->

```promptscript
@meta { id: "code-fix" syntax: "1.1.0" }

@restrictions {
  - "Never push directly to main branch"
  - "Never modify files outside the affected service directory"
}

@skills {
  code-fix: {
    description: "Locate code, create branch, write fix, create PR"
    allowedTools: ["Read", "Edit", "Bash", "Grep"]
    content: """
      For each critical finding:
      1. Locate the relevant source code
      2. Create a feature branch
      3. Apply the fix
      4. Run tests
      5. Create a pull request with the finding as context
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdJszEwAtJEIzBcAJ7sMhSTICMFAwAZVAXymsL3avCzUIjLBDZxhFwYIXSQAORgA3GGpBNABXOBxBMQgbRyh1QSxmQRIMCFZBACNqDFZGHBl3T28-QOCSOQgwBMhYV2ZQrDhxGEScVowwMBhHGDE1IP8HVujYpOp1QtZzS1ZuOABraChXYCKWeSUIHTcMjyj4Rns0JzZdEAAZZkZsVo2YOkEjmFusnLycR4B3ew5BZUez1eAAUAEpTfaCDBQKDML59AAqzGYK0kyBkoJeYhkjxkAFFolgcd4AEIYCLEmQAcRsaBkAF0ih4WOxOFhzoUQEz9gAxZjBF75J6-BzQ-7paKsADmiG5HgMgiuNz+uFaNlg-lyWDUDWojDuchgcsEACYKIIAMI2V5CbrYUI2N65fLGgDM5oAgmhyAlVeKVHtIQAWc2g0IZDhwJrGgCs5qtLz+QjCMMENgAjqFbIIvhBcG1WpBWJKpVDXCyOIQiYHvJyijNTCBTPSGGyJvgiKRyDAqLQQAwys02Pg9E2gA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

After `prs compile`, the `/ops` skill is available in all your AI agents with all phases flattened, tools unioned, and restrictions preserved per phase.

## See Also

- [Building Skills](https://getpromptscript.dev/guides/building-skills/index.md) — skill basics, parameters, and resource files
- [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md) — define inputs and outputs for phases
- [Inheritance](https://getpromptscript.dev/guides/inheritance/index.md) — single inheritance with `@inherit`
- [Multi-File Organization](https://getpromptscript.dev/guides/multi-file/index.md) — project-level file composition