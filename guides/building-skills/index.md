# Building Skills

`metadata` values must be YAML strings. Quote numeric and boolean values, for example
`version: "16"` instead of `version: 16`. PromptScript does not read other values, for example a
list, and prints a warning with the `SKILL.md` path, line and key. The compile goes on, and a target
which copies the frontmatter still gets the value as it is written.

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
| `inputs`        | object   | -        | Runtime input contract (see [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md))  |
| `outputs`       | object   | -        | Runtime output contract (see [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md)) |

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
      "./references/architecture.md"
      "./references/modules.md"
    ]
  }
}
```

These paths are relative to the `.prs` file which lists them. The files are copied like the ones of a
`SKILL.md`, to the same path in the skill folder of the output: `./references/modules.md` becomes
`references/modules.md` next to the generated `SKILL.md`. This also works for an imported skill, for an
`@extend` and for a [phase](https://getpromptscript.dev/guides/skill-composition/index.md#property-merging).

Compilation stops with an error when:

- a listed file does not exist
- the path is a symbolic link, or leads out of the folder of the file which lists it
- a file is larger than 1 MB, or the files of the skill are more than 100 or larger than 10 MB together
- two different files have the same path in the output. Rename one of them, or put it into another folder
- one file needs the path of another one as a folder, such as `notes` and `notes/a.md`

The error names the file which lists the path, and in a `.prs` file also the line.

The validator checks that referenced files use allowed extensions (PS025) and don't contain sensitive content (PS026).

## Behavior Properties (in .prs)

Properties like `userInvocable`, `disableModelInvocation`, `context`, and `agent` control how AI agents handle the skill. These are set in your `.prs` file. `allowedTools` can be set in `.prs`; native `SKILL.md` files use the Agent Skills `allowed-tools` frontmatter field. When both files set a field, [the `.prs` value wins](https://getpromptscript.dev/features/skills/index.md#fields-in-both-files):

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

| Property                 | Type     | Default | Supported by                     |
| ------------------------ | -------- | ------- | -------------------------------- |
| `userInvocable`          | boolean  | `true`  | Claude, Grok, GitHub, Factory    |
| `disableModelInvocation` | boolean  | `false` | Claude, Grok, GitHub, Factory    |
| `context`                | string   | -       | Claude (`"fork"` or `"inherit"`) |
| `agent`                  | string   | -       | Claude                           |
| `model`                  | string   | -       | Claude, Grok                     |
| `allowedTools`           | string[] | -       | Claude, Factory                  |

With `userInvocable: false` only the agent can use the skill, and it is not in the `/` menu. Grok Build
hides such a skill from the agent too, so nothing can use it there, and `prs compile` reports `PS4002`
for the `grok` target. With `disableModelInvocation: true` only the user can start the skill.

`model` takes the same values as agent `model` and is mapped through the
[model catalog](https://getpromptscript.dev/reference/models/index.md).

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
- Auto-skipped directories: `node_modules`, `.git`, the Git data of a vendored repository, `dist`, `build`, `coverage`, `test`, `__tests__`, and more (16+ patterns)
- Auto-skipped files of the registry cache: the ones which PromptScript writes into its own copy of a repository

### .skillignore

Add a `.skillignore` file to any skill directory for custom exclusion rules (gitignore syntax):

```gitignore
# .promptscript/skills/my-skill/.skillignore
*.log
tmp/
draft-*.md
```

The file is read only as a regular file of the project, up to 1 MB. It can be a link when its target
is in the same Git repository, or in the project or registry folder when there is no repository. A
link to another place, or a file which is too large or can not be read, is an error that names the file.

A skill with one reference file per framework is one way to keep framework rules apart. See
[Instructions per Framework](https://getpromptscript.dev/guides/inheritance/index.md#instructions-per-framework) for when it is better than
separate `.prs` files.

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

See [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md) for the full reference.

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

See [Markdown Imports](https://getpromptscript.dev/guides/markdown-imports/index.md) for syntax details, version pinning, and the `prs skills` management commands.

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

See [Build Your Registry](https://getpromptscript.dev/guides/registry/index.md) for details.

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

- [Skill Composition](https://getpromptscript.dev/guides/skill-composition/index.md) - Compose complex skills from multiple sub-skill phases
- [Markdown Imports](https://getpromptscript.dev/guides/markdown-imports/index.md) - Import skills directly via `@use` without external tools
- [Using npx skills](https://getpromptscript.dev/guides/npx-skills/index.md) - Install open-source skills from GitHub
- [Local Skills](https://getpromptscript.dev/guides/local-skills/index.md) - Full reference for skill resolution and resource handling
- [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md) - Define inputs and outputs
- [Shared Resources](https://getpromptscript.dev/guides/shared-resources/index.md) - Share files across all skills