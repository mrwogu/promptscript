---
title: Skill Contracts
description: Define inputs and outputs for skills to create clear interfaces
---

# Skill Contracts

Skills can declare their expected inputs and produced outputs, creating a clear contract for how they interact with the environment.

## Defining Contracts in SKILL.md

Add `inputs` and `outputs` sections to the YAML frontmatter:

```text
---
name: security-scan
description: Scan for vulnerabilities
inputs:
  files:
    description: List of file paths to scan
    type: string
  severity:
    description: Minimum severity level
    type: enum
    options: [low, medium, high]
    default: medium
outputs:
  report:
    description: Scan report in markdown
    type: string
  passed:
    description: Whether scan passed
    type: boolean
---

Scan the provided files for security issues.
Report findings with at least {{severity}} severity.
```

## Overriding a Contract in `.prs`

A skill with a `SKILL.md` can also set `inputs` and `outputs` in `@skills`:

```promptscript
@skills {
  security-scan: {
    inputs: {
      files: { description: "Changed files only", type: "string" }
    }
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq1kYRjdqE0cAWjhGDFYw6uDgiFY0N1MuuJ6VfTgu3ik2xrQsCDYUkABhHA71aTHYM1YoRwi6BUc0GCW4LEbWdQjeQprgu4effJB8gF0GTgvHfCJSchgVFoIAYADcYLQFqx8KlXkA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The `.prs` contract is used instead of the `inputs` or `outputs` of the `SKILL.md`, also in the
generated frontmatter, so list every field you want to keep. The compiler warns when the two differ.
When a file you import or inherit also declares the skill, its fields, with the ones from the
`SKILL.md`, are merged with yours first. Targets that filter the skill frontmatter, like Factory,
still leave the contract out.

## Field Properties

Each input or output field supports:

| Property      | Required  | Description                           |
| ------------- | --------- | ------------------------------------- |
| `description` | Yes       | What the field represents             |
| `type`        | Yes       | `string`, `number`, `boolean`, `enum` |
| `options`     | Enum only | Valid values for enum type            |
| `default`     | No        | Default value if not provided         |

## Combining with Parameters

A skill can have `params`, `inputs`, and `outputs` together:

- **params** - Template variables interpolated at compile time (`{{var}}` syntax)
- **inputs** - Runtime data the skill expects to receive
- **outputs** - Runtime data the skill produces

```text
---
name: code-review
description: Review {{language}} code
params:
  language:
    type: string
    default: typescript
inputs:
  files:
    description: Files to review
    type: string
outputs:
  issues:
    description: List of issues found
    type: string
  score:
    description: Quality score
    type: number
---

Review the provided {{language}} files.
```

## Validation

The PS017 validation rule checks contract definitions:

- Field types must be `string`, `number`, `boolean`, or `enum`
- Enum fields must include an `options` array
- Name collisions between `params` and `inputs` are flagged

## See Also

- [Local Skills](local-skills.md) - Managing skills in your project
- [Parameterized Skills](local-skills.md#parameterized-skills) - Making skills configurable with `{{var}}` templates
- [Shared Resources](shared-resources.md) - Share files across all skills
