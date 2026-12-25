---
title: Skills and Resources
description: Build portable AI skills with instructions, contracts, references, scripts, assets, and target-native output.
---

# Skills and Resources

Skills package reusable agent capabilities. A skill can contain instructions, invocation metadata,
input and output contracts, references, assets, and executable scripts.

PromptScript resolves each skill once and emits the target-native representation supported by each
configured AI platform.

## Inline Skill

```promptscript
@skills {
  security-review: {
    description: "Review code for application security risks"
    userInvocable: true
    disableModelInvocation: false
    allowedTools: ["Read", "Grep", "Bash"]
    content: """
      Review authentication, authorization, secret handling, input validation,
      dependency risk, and unsafe command execution.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq1kYRjdqE0cAWmoYADcIGHMw6uDgqThGRrQsCDYUkAAlDq7zHWYpFWZqMTRyCEZscas4Ooam3kayuDz+3jc96gBJVnbmLYAjWDCsajcYOIGlDGeYAFlFjAoLd7lsxhMVBhKp8asFoVALNIACrMZiVMLICIzCQROjhEAAcTaaDxBIAQhg4DgIgBdL4LdicLCTWIgBnBGadbpiNy2dibbZsfEYPk4FYQABeQtY+L2w2EvBwGE8UAgrHU+PVaD5vHa0Ig4hldA5vCkaE4UlYjEcRyUpRFngurDgGDAdl0JBVMiI+whrAoDLZZ14hQKIHytIYzOojnwRFI5BgVFoIAY7RgtB2+FSEaAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Directory Skill

Portable skills can use a complete directory:

```text
.promptscript/skills/security-review/
├── SKILL.md
├── LICENSE
├── references/
│   └── threat-model.md
├── scripts/
│   └── scan.sh
└── assets/
    └── report-template.md
```

`SKILL.md` frontmatter declares resources and scripts:

```yaml
---
name: security-review
description: Review code for application security risks
license: MIT
compatibility: Requires shell access
metadata:
  owner: security
allowed-tools: 'Read Grep Bash'
references:
  - references/threat-model.md
scripts:
  - scripts/scan.sh
inputs:
  path:
    type: string
    description: Path to review
outputs:
  report:
    type: string
    description: Review report
---
Review selected code and use bundled references when evaluating risk.
```

`allowed-tools`, and `allowedTools` in a `.prs` file, is a list, or one text with spaces or
commas between the tools. A space or a comma inside parentheses is part of the tool, for example
`Bash(git add:*)`.

PromptScript preserves the directory structure when producing native skill files. Script invocation
and executable file modes remain platform and operating-system specific.

A skill can be declared in `@skills` and also have a `SKILL.md` in `.promptscript/skills/`. The
declaration can sit in the entry file or in an imported fragment, the two are merged. Skills in
`.promptscript/skills/` that no file declares are added once, by the entry file.

### Fields in Both Files

A field of a `.prs` file always wins over the frontmatter of `SKILL.md`, whether it is written in
`@skills`, `@extend` or `@override`, or comes from an inherited or imported file. The generated
frontmatter has the `.prs` value, and the rest of the frontmatter stays as it is written.

| In `.prs`                | In `SKILL.md`              |
| ------------------------ | -------------------------- |
| `description`            | `description`              |
| `allowedTools`           | `allowed-tools`            |
| `userInvocable`          | `user-invocable`           |
| `disableModelInvocation` | `disable-model-invocation` |
| `argumentHint`           | `argument-hint`            |
| `context`                | `context`                  |
| `agent`                  | `agent`                    |
| `model`                  | `model`                    |
| `license`                | `license`                  |
| `compatibility`          | `compatibility`            |
| `metadata`               | `metadata`                 |
| `inputs`, `outputs`      | `inputs`, `outputs`        |

- When both files have the field with different values, one warning names the file and the line of
  both. It is about the value which is used. To use the value of `SKILL.md`, remove the field from
  the `.prs` file.
- When the values are equal, nothing changes and there is no warning. The order of `allowedTools`
  does not matter.
- When `SKILL.md` does not have the field, it is added. A `model` is added only for the targets
  which have a model for skills.
- The `.prs` value replaces the whole value, so list every tool or every `metadata` key you want to
  keep. See [Skill Contracts](../guides/skill-contracts.md#overriding-a-contract-in-prs) for
  `inputs` and `outputs`.
- `references` and `scripts` of both files are kept. The ones of a `.prs` file are not written to
  the frontmatter, because their paths are relative to the `.prs` file.
- When an imported file has the skill too, only what `.prs` files write counts. The fields of the
  frontmatter of an imported `SKILL.md` are not mixed into the ones of your own `SKILL.md`. The
  exceptions are `description`, `inputs` and `outputs`: the ones of the imported skill are used, and
  the warning names its file.
- A blank text does not count as a value, and a blank name in `allowedTools` is left out.
- The tools of an inline `@use` are added to the ones of `SKILL.md`, see
  [Skill Composition](../guides/skill-composition.md).

Factory skills with a `SKILL.md` get only the fields which the
[Factory docs](https://docs.factory.com/harness/skills) list, whichever file sets them: `name`,
`description`, `allowed-tools`, `enabled`, `user-invocable`, `disable-model-invocation`, `license`,
`compatibility`, `version` and `metadata`. Set `enabled` and `version` in the `SKILL.md`.
`compatibility` is one text there, so a list is left out. A `version: 1.0` is written as `"1.0"`,
because it must be text. An `enabled` which is not `true` or `false` is left out, and `prs validate`
reports it as `PS050`.

An imported or inherited skill can bring the `description` of its own `SKILL.md`. When no `.prs`
file gives one, that description is used over the one of another `SKILL.md` for the same skill,
such as the one in `.promptscript/skills/`, and the warning names the file it comes from.

## Skill Capabilities

| Capability                       | Purpose                            |
| -------------------------------- | ---------------------------------- |
| `description`                    | Discovery and invocation guidance  |
| `license` and `compatibility`    | Native skill metadata              |
| `metadata`                       | Additional native skill metadata   |
| `content`                        | Main skill instructions            |
| `allowedTools` / `allowed-tools` | Tool permissions                   |
| `userInvocable`                  | Manual user invocation             |
| `disableModelInvocation`         | Prevent automatic model invocation |
| `context`                        | Inherit or fork execution context  |
| `agent`                          | Select agent type                  |
| `model`                          | Select the model for the skill     |
| `requires`                       | Declare skill dependencies         |
| `references`                     | Bundle supporting documents        |
| `scripts`                        | Bundle executable helpers          |
| `inputs` and `outputs`           | Define typed skill contracts       |
| `params`                         | Parameterize reusable skills       |
| `examples`                       | Attach focused examples            |

`model` sets the model used while the skill is active. Claude Code and Grok
Build write it to the skill file, mapped through the
[model catalog](../reference/models.md) the same way as agent models. Other
targets have no skill model field and leave it out.

Which targets can keep a skill from the agent or from the user is in
[Who Can Start a Skill](../guides/building-skills.md#who-can-start-a-skill). Compilation reports `PS4002`
for the ones which cannot.

For skills backed by a SKILL.md file, a `model` set in `.prs` wins over the
SKILL.md frontmatter, and a frontmatter model without a `.prs` one is mapped
the same way. A model the target cannot run is left out of the skill file and
reported with a PS4004 warning during compilation.

## Universal and Native Paths

PromptScript can discover shared skills from the universal `.agents/skills/` directory:

```yaml
universalDir: .agents
```

Target formatters then emit native paths such as:

- `.claude/skills/<name>/SKILL.md`
- `.github/skills/<name>/SKILL.md`
- `.factory/skills/<name>/SKILL.md`
- `.opencode/skills/<name>/SKILL.md`
- `.agents/skills/<name>/SKILL.md`

Gemini full mode emits interoperable `.agents/skills/<name>/skill.md` files alongside native
commands under `.gemini/commands/`.

## Path Tokens

Skill text often points at the skill's own files. A fixed path like
`.factory/skills/lint/check.py` is wrong once the same skill compiles for
Claude Code. Write a path token instead and every target writes its own path:

| Token               | Claude Code example   | Factory example        |
| ------------------- | --------------------- | ---------------------- |
| `{{prs.dotDir}}`    | `.claude`             | `.factory`             |
| `{{prs.skillsDir}}` | `.claude/skills`      | `.factory/skills`      |
| `{{prs.skillDir}}`  | `.claude/skills/lint` | `.factory/skills/lint` |

```promptscript
@skills {
  lint: {
    description: "Lint changed files"
    content: """
      Run `python {{prs.skillDir}}/check.py` on the changed files.
      For formatting use the script in {{prs.skillsDir}}/format.
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq14oCHYw6uDgqThGagg0LAg2FJAAGXqsHRwMVnVpFX04POadNg4G8JBYlZq5gCUPXgADNEdcI2BgGjgKMoqAEQhqfPyAekYcGEZSqkcdwxtnkbGJmUgsDOcTmADFmNQVBCSNhuuNeG44HZbLJ2p1hvVeMdTudylBKtdbg8wNDsBQQctVnFCgUQPkALoMThYaiOfBEUjkGBUWggBgANxgtB6rHwqTpQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Tokens work in every generated file, so agents and commands can use
`{{prs.dotDir}}` and `{{prs.skillsDir}}` too. `{{prs.skillsDir}}` follows
`skillBaseDir` when it is set. `{{prs.skillDir}}` has a value only in the files
of a skill directory; anywhere else, and for a target without such a
directory, the token stays as written and compilation reports a `PS4002`
warning. Only these exact tokens are replaced, other `{{...}}` text such as
Mermaid hexagons `{{"label"}}` is not touched. Write `\{{prs.dotDir}}` to keep
the token itself in the output.

## Filter Skills Per Target

```yaml
id: filtered-skills-project
syntax: '1.4.0'

targets:
  - factory:
      version: full
      includeSkills:
        - security-review
        - release
  - claude:
      version: full
      includeSkills: true
```

Use `skillBaseDir` when generating skills inside a plugin, package, or nested monorepo build:

```yaml
builds:
  payments:
    output: packages/payments
    targets:
      - factory:
          version: full
          skillBaseDir: .factory/skills
```

## Import Skills

Skills can come from local files, registries, or Git repositories:

```promptscript
@use ./skills/security-review.md
@use @company/skills/release@^2.0.0
@use github.com/acme/agent-skills/database-review@1.3.0
```

Remote references are recorded in `promptscript.lock` with commit and integrity information.

## Related Documentation

- [Building Skills](../guides/building-skills.md)
- [Local Skills](../guides/local-skills.md)
- [Skill Composition](../guides/skill-composition.md)
- [Skill Contracts](../guides/skill-contracts.md)
- [Shared Resources](../guides/shared-resources.md)
- [Language Reference: `@skills`](../reference/language.md#skills)
