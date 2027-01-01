# Using npx skills with PromptScript

> **Note:** With PromptScript v1.8+, you can import skills directly using `@use` - no need for `npx skills` or `skills.sh`. See [Markdown Imports](https://getpromptscript.dev/guides/markdown-imports/index.md).

The [`skills`](https://www.npmjs.com/package/skills) CLI lets you install open-source skills from GitHub repositories directly into your project. PromptScript compiles these skills to all your AI coding agents automatically.

## Quick Start

### 1. Browse available skills

```bash
# List all skills in the official Anthropic skills repo
npx skills add anthropics/skills --list

# List skills from any GitHub repo
npx skills add vercel-labs/agent-skills --list
```

### 2. Install a skill

```bash
# Install to .promptscript/skills/ for PromptScript projects
npx skills add anthropics/skills \
  --skill frontend-design \
  --dir .promptscript/skills

# Install multiple skills
npx skills add anthropics/skills \
  --skill commit \
  --dir .promptscript/skills

npx skills add anthropics/skills \
  --skill code-review \
  --dir .promptscript/skills
```

This creates the following structure:

```
.promptscript/
└── skills/
    ├── frontend-design/
    │   ├── SKILL.md
    │   ├── data/
    │   │   └── colors.csv
    │   └── scripts/
    │       └── search.py
    ├── commit/
    │   └── SKILL.md
    └── code-review/
        └── SKILL.md
```

### 3. Reference skills in your `.prs` file

```promptscript
@skills {
  frontend-design: {
    description: "UI/UX design with searchable databases"
  }

  commit: {
    description: "Create git commits"
    userInvocable: true
  }

  code-review: {
    description: "Review code changes"
    userInvocable: true
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqxVXdk5xAFopOAh1VjDq4OCWxmoINCwINhSQAFUASQB6MYANXha2q3MTHFkYDGpGHAwAI1gF7D2MOHg84MLWON0SE064nvg+gaGR8JAAYWoNjl51Ex0zBIt1M526blO1AmrAAbsxGHtYGEsNQ3DA4pdrswpI1vjCIDBzPcao84M9BsMOu8AEowfGEwFSHQ7VjqM4gB68CEwKGw+GImDI1HomqXfIgfIAXQYnBRjnwRFI5BgVFoIAYMJ5rTY+FSEqAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

You only need the skill name and optional metadata. PromptScript loads content from `SKILL.md` automatically.

### 4. Compile

```bash
prs compile
```

Each skill, including its resource files, is copied to every configured target with native skill
support:

```
.claude/skills/frontend-design/SKILL.md
.claude/skills/frontend-design/data/colors.csv
.claude/skills/frontend-design/scripts/search.py
.factory/skills/frontend-design/SKILL.md
.factory/skills/frontend-design/data/colors.csv
.factory/skills/frontend-design/scripts/search.py
.gemini/skills/frontend-design/SKILL.md
...
```

## Alternative: `.agents/` directory

By default, `npx skills add` installs to `.agents/skills/`. PromptScript discovers this directory automatically without any extra configuration:

```bash
# Default install location (no --dir flag)
npx skills add anthropics/skills --skill commit
# Installs to .agents/skills/commit/SKILL.md
```

PromptScript checks skills in this order:

1. `.promptscript/skills/<name>/` (local, highest priority)
2. `.agents/skills/<name>/` (universal directory)
3. Registry (lowest priority)

If you prefer to keep `npx skills` defaults and not use `--dir`, everything works out of the box. When
the installer makes `.claude/skills/<name>` a link to the skill in `.agents/skills/`, `prs compile`
leaves the linked folder as it is, because the tool finds the skill there already. It also writes nothing
into the folder of the installed skill. Use `--dir .promptscript/skills` for a skill which you want to
change in your `.prs` file, then each target gets the change. See
[Skills Installed by Another Tool](https://getpromptscript.dev/guides/local-skills/index.md#skills-installed-by-another-tool).

To turn off that PromptScript reads `.agents/`:

```yaml
# promptscript.yaml
universalDir: false
```

## Skill Sources

### Official repositories

| Repository                                                         | Command                                          |
| ------------------------------------------------------------------ | ------------------------------------------------ |
| [Anthropic Skills](https://github.com/anthropics/skills)           | `npx skills add anthropics/skills --list`        |
| [Vercel Agent Skills](https://github.com/vercel-labs/agent-skills) | `npx skills add vercel-labs/agent-skills --list` |

### Community skills

Any GitHub repository that contains skill directories (with `SKILL.md` files) works:

```bash
npx skills add someone/their-skills \
  --skill my-skill \
  --dir .promptscript/skills
```

### OpenSkills

[OpenSkills](https://github.com/numman-ali/openskills) is another skill installer:

```bash
npx openskills install frontend-design \
  --dir .promptscript/skills
```

## Overriding skill metadata

When a skill from `npx skills` doesn't have the exact settings you need, override them in your `.prs` file:

```promptscript
@skills {
  commit: {
    description: "Create commits with conventional format"
    userInvocable: true          # Override default
    disableModelInvocation: true # Override default
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mEhITMOrg4Kk4RmoINCwINhSQAGFqGGw7XQbTXnMTHFrWADdOHrYMKBVmahJsPJbeNzgYagBJBeZGDAAjWDCsajc7Xce+AHlF6k6pXikwDDcoLDirSUl1gAFlmFIoCd5mdsL1WDc7nYXm8PnZvr9-nFCgUQPkALoMJbURz4IikcgwKi0EAMN5weH4VJ4oA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The body comes from `SKILL.md`, also when the skill in `@skills` has a `content`. To replace it, use an [`@extend`](https://getpromptscript.dev/guides/skill-overlays/index.md#skills-found-on-disk). For the other fields the `.prs` file wins, for example `allowedTools` over `allowed-tools` in the frontmatter, and a warning names both places when the values differ. See [Fields in Both Files](https://getpromptscript.dev/features/skills/index.md#fields-in-both-files).

## Parameterized skills

Some skills accept parameters via `{{variable}}` templates in their `SKILL.md`:

```text
---
name: code-review
description: Review {{language}} code
params:
  language:
    type: string
    default: typescript
---

Review the provided {{language}} files.
```

Pass parameter values in your `.prs` file:

```promptscript
@skills {
  code-review: {
    language: "python"
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAqx1mKQBaahgANwgYczDq4OCoDFZ1Nw0YFJA0R1w2PODCgpB8gF0GTixqR3wiUnIYKloQBmaYWgg2fFS5oA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

## Updating skills

To update an installed skill, reinstall it:

```bash
npx skills add anthropics/skills \
  --skill frontend-design \
  --dir .promptscript/skills
```

This overwrites the existing skill directory with the latest version.

## Security

Treat third-party skills as executable dependencies. Before installing or updating one:

1. Review `SKILL.md`, scripts, hooks, and bundled resources.
2. Pin the repository to a reviewed commit or release when the installer supports it.
3. Inspect the resulting git diff before running any bundled script.
4. Review updates independently instead of assuming a previously trusted repository is unchanged.

## Version control

Commit installed skills to git. They are part of your project's AI configuration:

```bash
git add .promptscript/skills/
git commit -m "feat: add frontend-design and commit skills"
```

## See Also

- [Local Skills](https://getpromptscript.dev/guides/local-skills/index.md) - Full reference for local skills, resolution order, and resource files
- [Building Skills](https://getpromptscript.dev/guides/building-skills/index.md) - Create your own skills from scratch
- [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md) - Define inputs and outputs for skills
- [Shared Resources](https://getpromptscript.dev/guides/shared-resources/index.md) - Share files across all skills