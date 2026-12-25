---
title: Building Skills
description: Create custom skills for PromptScript - from simple instructions to parameterized skills with resource files
---

# Building Skills

`metadata` values must be YAML strings. Quote numeric and boolean values, for example
`version: "16"` instead of `version: 16`. Invalid values produce a diagnostic with the
`SKILL.md` path and line.

Skills are reusable units of AI instructions. Each skill is a directory with a `SKILL.md` file and optional resource files. PromptScript compiles them to all your AI coding agents.

## Minimal Skill

A skill only needs a `SKILL.md` file:

```
.promptscript/skills/
└── my-skill/
    └── SKILL.md
```

```markdown
---
name: my-skill
description: Short description of what this skill does
---

Detailed instructions for the AI assistant.
Explain what the skill should do, step by step.
```

Reference it in your `.prs` file:

```promptscript
@skills {
  my-skill: {
    description: "Short description of what this skill does"
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq14SRwBaMoqw6uDgqThGagg0LAg2FJAAZRxmaixeDq6evqNmMF5zHGwFHCVZcqgoSeZ4PODCgpB8gF0GTixqR3wiUnIYKloQBgA3GFp+1nxU46A" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

That's it. Run `prs compile` and the skill is available in all your AI agents.

## SKILL.md Frontmatter

The YAML frontmatter defines the skill's identity and content:

```markdown
---
name: code-review
description: Security-focused code review
---

Instructions here...
```

| Property        | Type     | Default  | Description                                                         |
| --------------- | -------- | -------- | ------------------------------------------------------------------- |
| `name`          | string   | required | Skill identifier (matches directory name)                           |
| `description`   | string   | required | What the skill does                                                 |
| `license`       | string   | -        | License for the skill                                               |
| `compatibility` | string   | -        | Runtime requirements or compatible tools                            |
| `metadata`      | object   | -        | Additional string metadata                                          |
| `allowed-tools` | string[] | -        | Tools the skill may use                                             |
| `params`        | object   | -        | Parameter definitions for `{{variable}}` templates                  |
| `references`    | string[] | -        | File paths to attach to the skill's context (see below)             |
| `scripts`       | string[] | -        | Executable helper paths to attach to the skill                      |
| `inputs`        | object   | -        | Runtime input contract (see [Skill Contracts](skill-contracts.md))  |
| `outputs`       | object   | -        | Runtime output contract (see [Skill Contracts](skill-contracts.md)) |

Frontmatter is parsed as constrained YAML. Malformed YAML, aliases, anchors, explicit tags, and
oversized values are rejected with a source location. Unknown fields remain available through
frontmatter pass-through when a formatter supports them.

### Frontmatter limits

To bound parsing and conversion work, SKILL.md frontmatter is limited to:

- 256 KiB document size
- 10,000 YAML nodes
- 32 nesting levels
- 2,000 entries per mapping or items per sequence
- 64 KiB per string value

Documents exceeding any limit are rejected before YAML values are converted.

## Declaring References

Use `references` in SKILL.md frontmatter to attach files to the skill's context:

```markdown
---
name: architecture-review
description: Review architecture decisions
references:
  - references/architecture.md
  - references/modules.md
---

Review the architecture using the attached context files.
```

Formatters emit referenced files alongside `SKILL.md` in the output directory. Allowed types: `.md`, `.json`, `.yaml`, `.yml`, `.txt`, `.csv`. Paths are relative to the `SKILL.md` file.

You can also declare references in your `.prs` file using the `references` property on a skill definition:

```promptscript
@skills {
  architecture-review: {
    description: "Review architecture decisions"
    references: [
      ./references/architecture.md
      ./references/modules.md
    ]
  }
}
```

The validator checks that referenced files use allowed extensions (PS025) and don't contain sensitive content (PS026).

## Behavior Properties (in .prs)

Properties like `userInvocable`, `disableModelInvocation`, `context`, and `agent` control how AI agents handle the skill. These are set in your `.prs` file. `allowedTools` can be set in `.prs`; native `SKILL.md` files use the Agent Skills `allowed-tools` frontmatter field. When both files set a field, [the `.prs` value wins](../features/skills.md#fields-in-both-files):

```promptscript
@skills {
  code-review: {
    description: "Security-focused code review"
    userInvocable: true
    context: "fork"
    agent: "general-purpose"
    allowedTools: ["Read", "Grep", "Bash"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCpOEZqCDQsCDYUkABlGEY3AaxHerBmabhpWqleJtb2vO7eNxXqAElWZqWMACNYMKxqNxg44JZ2IiwxxepSne6NTlfwkHUnBgaig9TQMzQzBWX2CGCgUAs0gAKsxmJUwsgIgAlGASCJ0f4AcSaaHx-wAQhg4DgIgBdOKFAogfK0hi-aiOfBEUjkGBUWggBjNYFwEasfCpZlAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

| Property                 | Type     | Default | Supported by                                        |
| ------------------------ | -------- | ------- | --------------------------------------------------- |
| `userInvocable`          | boolean  | `true`  | See [Who Can Start a Skill](#who-can-start-a-skill) |
| `disableModelInvocation` | boolean  | `false` | See [Who Can Start a Skill](#who-can-start-a-skill) |
| `context`                | string   | -       | Claude (`"fork"` or `"inherit"`)                    |
| `agent`                  | string   | -       | Claude                                              |
| `model`                  | string   | -       | Claude, Grok                                        |
| `allowedTools`           | string[] | -       | Claude, Factory                                     |

`model` takes the same values as agent `model` and is mapped through the
[model catalog](../reference/models.md).

### Who Can Start a Skill

With `userInvocable: false` only the agent can use the skill, and it is not in the `/` menu. With
`disableModelInvocation: true` only the user can start the skill. Both must be `true` or `false`
without quotes. `prs validate` reports another value as `PS050`, also in the frontmatter of a
`SKILL.md`. It also checks `enabled`, which exists only in a `SKILL.md`. A value in a `.prs` file wins
over the one of the `SKILL.md`.

A target gets these settings when its documentation has a field for them:

| Target                                                                                            | `disableModelInvocation: true`                 | `userInvocable: false`             |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------- |
| Claude, GitHub, Factory, CodeBuddy, Command Code, Mistral Vibe, OpenClaw, Pochi, Qwen Code, Crush | `disable-model-invocation: true`               | `user-invocable: false`            |
| Grok                                                                                              | `disable-model-invocation: true`               | Hides the skill from the agent too |
| Windsurf                                                                                          | `triggers: [user]`                             | `triggers: [model]`                |
| Codex                                                                                             | `agents/openai.yaml` with an invocation policy | Warning                            |
| Cursor, OpenCode, Pi                                                                              | `disable-model-invocation: true`               | Warning                            |
| GitLab Duo                                                                                        | Warning                                        | Default for the menu, see below    |
| Other targets with skills                                                                         | Warning                                        | Warning                            |

For the cells with a warning, and for `userInvocable: false` with Grok, `prs compile` reports one
`PS4002` which names the skills. To keep such a skill out of a target, use
[`includeSkills`](../reference/config.md).

- Codex, Cursor and Amp share `.agents/skills`, so all three write the same `SKILL.md`. Another target
  with `skillBaseDir: .agents/skills` writes that file too. When the target needs a field which the file
  does not have, `prs compile` reports `PS4002`.
- When a skill brings its own `agents/openai.yaml`, that file is kept. A file which you wrote in the
  generated folder is kept too, and `prs compile` says so when it has no invocation policy. Use
  `--force` to replace it.
- Crush makes a skill a command only with `user-invocable: true`. It is written when `userInvocable` is
  `true`, and for a skill with `disableModelInvocation: true`, also when the skill has a `SKILL.md`.
- The `triggers` field is documented for the Devin CLI, which reads the skills of Windsurf. A `SKILL.md`
  with its own `triggers` keeps them, and `PS4002` says when they differ from the settings.
- GitLab Duo leaves a skill out of the slash command menu unless its metadata says otherwise, so nothing
  is written. This is only about the menu: a user can still ask for the skill.

## Writing Good Instructions

### Be specific about what and how

```markdown
---
name: security-audit
description: Audit code for OWASP Top 10 vulnerabilities
---

## What to Check

Scan the provided code for these vulnerability categories:

1. **Injection** - SQL, NoSQL, OS command, LDAP
2. **Broken Authentication** - weak passwords, session fixation
3. **Sensitive Data Exposure** - PII in logs, unencrypted storage
4. **Security Misconfiguration** - debug mode, default credentials

## Output Format

For each finding:

- Severity: Critical / High / Medium / Low
- Location: file and line
- Description: what the vulnerability is
- Fix: how to remediate it

## What NOT to Do

- Don't modify code without explicit approval
- Don't skip files based on extension
- Don't report false positives for framework-handled concerns
```

### Use structured sections

Skills work best when they have clear sections that tell the AI exactly what to do:

- **What to check / What to do** - the task itself
- **Output format** - expected structure of the response
- **Constraints** - boundaries and restrictions
- **Examples** - concrete input/output pairs

## Adding Resource Files

Place files alongside `SKILL.md` to include data, scripts, or templates:

```
.promptscript/skills/ui-design/
├── SKILL.md
├── data/
│   ├── colors.csv
│   ├── typography.csv
│   └── stacks/
│       ├── react.csv
│       └── vue.csv
└── scripts/
    └── search.py
```

All files are copied to every compilation target:

```
.claude/skills/ui-design/SKILL.md
.claude/skills/ui-design/data/colors.csv
.claude/skills/ui-design/scripts/search.py
```

Reference resource files in your instructions using the target path. For example, in your `SKILL.md`:

```yaml
# SKILL.md frontmatter
name: ui-design
description: UI design with searchable databases
```

Then in the body, reference the script with the compilation target path:

```text
python3 .claude/skills/ui-design/scripts/search.py "query"
```

And list available data files:

- `data/colors.csv` - Color palettes and accessibility info
- `data/typography.csv` - Font pairings and sizing scales

### Resource file limits

- Maximum 1 MB per file
- Maximum 10 MB total per skill
- Maximum 100 files per skill
- Binary files (containing null bytes) and symlinks are excluded
- Path traversal attempts (`../`) are rejected
- Auto-skipped files: `.env`, lock files (`pnpm-lock.yaml`, `yarn.lock`, `package-lock.json`), config files (`package.json`, `tsconfig.json`, `Dockerfile`), ESLint/Prettier configs, and more (45+ patterns)
- Auto-skipped directories: `node_modules`, `.git`, `dist`, `build`, `coverage`, `test`, `__tests__`, and more (16+ patterns)

### .skillignore

Add a `.skillignore` file to any skill directory for custom exclusion rules (gitignore syntax):

```gitignore
# .promptscript/skills/my-skill/.skillignore
*.log
tmp/
draft-*.md
```

## Parameterized Skills

Make skills reusable across projects with `{{variable}}` templates:

```markdown
---
name: test-generator
description: Generate {{framework}} tests for {{language}} code
params:
  language:
    type: string
    default: typescript
  framework:
    type: enum
    options: [vitest, jest, mocha, pytest]
    default: vitest
  coverage:
    type: number
    default: 80
---

Write comprehensive {{framework}} tests for the provided {{language}} code.
Target {{coverage}}% code coverage.
```

Pass values in the `.prs` file:

```promptscript
@skills {
  test-generator: {
    language: "python"
    framework: "pytest"
    coverage: 90
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqwV4LABadU4YNSxmajDq4OCoDFZ1Nw0YFJA0R1w2PO6VNSFzdtKRsY44LCnulgA3FqGwgE5cmsKCkHyAXQZOLGpHfCJSchgqWhAGbdoINnxU06A" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Parameter types

| Type      | Description               | Example                                                  |
| --------- | ------------------------- | -------------------------------------------------------- |
| `string`  | Free text                 | `"typescript"`                                           |
| `number`  | Numeric value             | `90`                                                     |
| `boolean` | True/false                | `true`                                                   |
| `enum`    | One of predefined options | `"strict"` (with `options: [relaxed, standard, strict]`) |

## Skill Contracts

Define formal inputs and outputs for skills that interact with external data:

```markdown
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

See [Skill Contracts](skill-contracts.md) for the full reference.

## Skill Dependencies

Declare that one skill requires another:

```promptscript
@skills {
  lint-check: {
    description: "Run linting"
  }

  full-review: {
    description: "Complete code review"
    requires: ["lint-check"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq14oCHYAWkYcGEZSsOrg4Kk4RmoINCwINhSQACUPWvqh1nU84MLWOLA3KCgG6hgANwgYcw647vg+gaGR8JAAYWZo4TsWKV5Nnb35rs2ARzcITbgw5AidUazVapQiAF04ot8iB8uCGJwsNRHPgiKRyDAqLQQAwtjBaMNWPhUrCgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

PromptScript validates that required skills exist and have no circular dependencies.

## Testing Your Skill

### 1. Compile and inspect output

```bash
prs compile
```

Check the generated files:

```bash
cat .claude/skills/my-skill/SKILL.md
```

### 2. Validate

```bash
prs validate --strict
```

This checks:

- Parameter types are valid (PS015)
- Required skills exist (PS016)
- Contract definitions are correct (PS017)

### 3. Try it

Open your AI coding agent and invoke the skill. For user-invocable skills in Claude Code:

```
/my-skill
```

## Publishing Skills

### Share via direct import (v1.8+)

Once your skill is in a public Git repository, others can import it directly using `@use` — no installer needed:

```
@use github.com/your-org/your-skills/my-skill@1.0.0
```

See [Markdown Imports](markdown-imports.md) for syntax details, version pinning, and the `prs skills` management commands.

### Share via Git (npx skills)

Push your skill directory to a GitHub repository. Others install it with:

```bash
npx skills add your-org/your-skills \
  --skill my-skill \
  --dir .promptscript/skills
```

### Share via registry

Add skills to your PromptScript registry as part of a package:

```
my-registry/
└── @company/
    └── skills/
        └── security-audit/
            └── SKILL.md
```

Teams inherit them with `@use @company/skills`.

See [Build Your Registry](registry.md) for details.

## Examples

### Simple commit skill

```
.promptscript/skills/commit/
└── SKILL.md
```

```markdown
---
name: commit
description: Create well-structured git commits
---

When creating commits:

1. Use conventional commit format: `type(scope): description`
2. Types: feat, fix, docs, style, refactor, test, chore
3. Keep the first line under 72 characters
4. Add a blank line before the body
5. Explain why, not what
```

Reference in `.prs` with behavior properties:

```promptscript
@skills {
  commit: {
    description: "Create well-structured git commits"
    userInvocable: true
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mEhITMOrg4Kk4RmoINCwINhSQAGFqGGw7cxgoKABaOCxqN0YsN2GZdRNa+pM4PJbeNzgYagBJVgA3ZkYMACNYMLm3GDjCgpB8gF0GTjnHfCJSchgVFoIAYp0OcF6rHwqVeQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Review skill with checklist

```
.promptscript/skills/review/
├── SKILL.md
└── checklist.md
```

```markdown
---
name: review
description: Code review with checklist
---

Review the code changes using the checklist in `checklist.md`.

For each item:

- PASS: requirement met
- FAIL: requirement not met, explain why
- N/A: not applicable

Summarize findings at the end.
```

Reference in `.prs` with behavior properties:

```promptscript
@skills {
  review: {
    description: "Code review with checklist"
    userInvocable: true
    allowedTools: ["Read", "Grep"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq15qGAA3CBhzMOrg4Kk4RmoINCwINhSQAGFmKVqGpvNecxMcHRwYRlKoJSw89t43OBhqAElWeuZGDAAjWDCsajcYOOCMKCgLaQAVZmZKsOQIgCUYCQidHCIAA4nU0BEALpxQoFED5SEMThXRz4IikcgwKi0EAMeq7OADVj4VLwoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

### Data-driven skill with scripts

```
.promptscript/skills/stack-advisor/
├── SKILL.md
├── data/
│   ├── frameworks.csv
│   └── benchmarks.json
└── scripts/
    └── compare.py
```

```yaml
# SKILL.md frontmatter
name: stack-advisor
description: Technology stack recommendations backed by data
```

The body references the script and data files:

```text
## Available Tools

Run comparisons:
python3 .claude/skills/stack-advisor/scripts/compare.py "react" "vue"

## Data Sources
- data/frameworks.csv - Framework comparison matrix
- data/benchmarks.json - Performance benchmarks

## Process
1. Understand the requirements
2. Search the data for matching frameworks
3. Run comparisons if needed
4. Recommend with data-backed reasoning
```

## See Also

- [Skill Composition](skill-composition.md) - Compose complex skills from multiple sub-skill phases
- [Markdown Imports](markdown-imports.md) - Import skills directly via `@use` without external tools
- [Using npx skills](npx-skills.md) - Install open-source skills from GitHub
- [Local Skills](local-skills.md) - Full reference for skill resolution and resource handling
- [Skill Contracts](skill-contracts.md) - Define inputs and outputs
- [Shared Resources](shared-resources.md) - Share files across all skills
