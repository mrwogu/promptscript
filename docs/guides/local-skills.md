---
title: Local Skills
description: Install and manage skills directly in your project without a registry
---

# Local Skills

Drop skills directly into your project's `.promptscript/skills/` directory. No registry configuration needed - PromptScript discovers them automatically and copies all resource files (CSV data, Python scripts, images) to every compilation target.

## Why Local Skills?

| Approach                                   | Best for                                                     |
| ------------------------------------------ | ------------------------------------------------------------ |
| Registry (`@inherit`, `@use`)              | Shared org-wide standards, versioned packages                |
| **Local skills** (`.promptscript/skills/`) | Third-party skills, project-specific skills, rapid iteration |

Local skills solve a real problem: skills from the open-source ecosystem come as directories with a `SKILL.md` and resource files. Previously, you had to inline their content into `.prs` files and manually manage resource files. Now you just drop the directory in and reference the skill name.

### Key advantages

- **Zero config** - put a folder in `skills/`, reference it in `@skills {}`, done
- **Resource files preserved** - CSV data, Python scripts, shell scripts, images - everything alongside `SKILL.md` gets copied to all targets automatically
- **Works with any skill source** - [Skills.sh](https://github.com/anthropics/skills), [OpenSkills](https://github.com/numman-ali/openskills), [SkillKit](https://github.com/rohitg00/skillkit), manual downloads, or your own creations
- **Multi-target** - one skill directory compiles to `.claude/skills/`, `.factory/skills/`, `.agents/skills/`, `.opencode/skills/`, `.github/skills/` simultaneously
- **No registry needed** - works alongside registry-based inheritance without conflicts

## Directory Structure

```
my-project/
├── .promptscript/
│   ├── project.prs              # References skills by name
│   └── skills/                  # ← Local skills directory
│       ├── ui-ux-pro-max/       # Skill with resource files
│       │   ├── SKILL.md         # Skill instructions
│       │   ├── data/            # CSV databases
│       │   │   ├── colors.csv
│       │   │   ├── typography.csv
│       │   │   └── stacks/
│       │   │       ├── react.csv
│       │   │       └── vue.csv
│       │   └── scripts/         # Python tools
│       │       ├── search.py
│       │       └── design_system.py
│       └── commit/              # Simple skill (just SKILL.md)
│           └── SKILL.md
└── promptscript.yaml
```

## Getting Started

### 1. Create the skills directory

```bash
mkdir -p .promptscript/skills
```

### 2. Add a skill

You can add skills from multiple sources:

::::tabs
:::tab[prs CLI]

Add a local skill directory (or a `SKILL.md` file) without any manual
`.prs` editing. The SKILL.md is validated and a `@use` line is inserted
for you:

```bash
# Reference the skill where it lies (must stay inside the project root)
prs skills add ./vendor/my-skill

# Install into .promptscript/skills/ instead (e.g. a downloaded artifact)
prs skills add ~/Downloads/skills/my-skill --copy

# Replace an already-installed skill with the same name
prs skills add ~/Downloads/skills/my-skill --copy --force
```

Local skills are not recorded in `promptscript.lock` - there is no commit
to pin. See [`prs skills add`](../reference/cli.md#prs-skills-add) for the
full rules.
:::
:::tab[npx skills (Skills.sh)]

The [`skills`](https://www.npmjs.com/package/skills) CLI from the Agent Skills ecosystem
lets you install skills from any GitHub repository:

```bash
# Browse available skills
npx skills add anthropics/skills --list

# Install a specific skill to your local skills directory
npx skills add anthropics/skills \
  --skill frontend-design \
  --dir .promptscript/skills

# Install from any GitHub repo
npx skills add vercel-labs/agent-skills \
  --skill ui-design \
  --dir .promptscript/skills
```

:::
:::tab[npx openskills]

[OpenSkills](https://github.com/numman-ali/openskills) provides a universal skills loader:

```bash
# Install a skill
npx openskills install frontend-design \
  --dir .promptscript/skills
```

:::
:::tab[Manual download]

Copy any skill directory that contains a `SKILL.md`:

```bash
# From a git repo
git clone --depth 1 https://github.com/someone/cool-skill.git /tmp/cool-skill
cp -r /tmp/cool-skill .promptscript/skills/cool-skill

# Or just create your own
mkdir -p .promptscript/skills/my-skill
cat > .promptscript/skills/my-skill/SKILL.md << 'EOF'
---
name: my-skill
description: My custom skill
---

Instructions for this skill...
EOF
```

:::
::::

### 3. Reference the skill in your `.prs` file

```promptscript
@skills {
  ui-ux-pro-max: {
    description: "UI/UX design intelligence with searchable databases"
    userInvocable: false
  }

  commit: {
    description: "Create git commits"
    userInvocable: true
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344AGtoKGVAq143CABaN0J6mmZ6kiSw6uDgqThGagg0LAg2FJAAVQBJAHoJgA1ePoh1Kwh2GCgoFc5GO3MTHFkYDGpGHAwAI1gl7CuMOHg8ntrH6inWADdmRivYMLAGEqMDihVYcV0JBMXTivXgAyGIzG4RAAGFqCcOLx1CYdMwSFDTM8em43h9vr9rjAwlhqG4QTUwfkQPkALoMTi0xz4IikcgwKi0EAMT4wWijVj4VIsoA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The `content` field is optional - if a matching `SKILL.md` exists in `.promptscript/skills/<name>/`, it's loaded automatically. You only need to declare the skill name and any metadata overrides.

### 4. Compile

```bash
prs compile
```

PromptScript will:

1. Find `SKILL.md` in `.promptscript/skills/<name>/`
2. Discover all resource files alongside it
3. Copy everything to each target's skill directory

```
# Output for a project targeting claude + factory + gemini:
✓ .claude/skills/ui-ux-pro-max/SKILL.md
✓ .claude/skills/ui-ux-pro-max/data/colors.csv
✓ .claude/skills/ui-ux-pro-max/scripts/search.py
✓ .factory/skills/ui-ux-pro-max/SKILL.md
✓ .factory/skills/ui-ux-pro-max/data/colors.csv
✓ .factory/skills/ui-ux-pro-max/scripts/search.py
✓ .gemini/skills/ui-ux-pro-max/SKILL.md
✓ .gemini/skills/ui-ux-pro-max/data/colors.csv
✓ .gemini/skills/ui-ux-pro-max/scripts/search.py
```

## How Resolution Works

When PromptScript encounters a skill name in `@skills {}`, it looks for the skill file in this order:

1. **Local skills** - `.promptscript/skills/<name>/SKILL.md`
2. **Universal directory** - `.agents/skills/<name>/SKILL.md` _(enabled by default)_
3. **Imported file** - a skill file which the project imports with `@use`, with any file name
4. **Registry** - `<registry>/@skills/<name>/SKILL.md`

The first one found gives the body and the frontmatter. A registry skill which comes after another one is not used, also not its resource files. When a `.prs` file sets its own `content` for an imported skill, that `content` is used and the rest still comes from the imported file.

There is one exception. When a file which you `@inherit` declares a skill with the same name in `.prs`, and the `@use` of the skill file stands before that `@inherit`, the registry skill is used. To get the imported file, write its `@use` in the inherited file instead. When the inherited file has its own `SKILL.md` for that name, the two skills must be equal, else it is an error from syntax `1.5.0`.

Local skills take priority over registry skills with the same name, letting you override or customize registry-provided skills per project.

When a local `SKILL.md` replaces an imported skill, `disable-model-invocation: true` and `user-invocable: false` of that skill stay. Write `disable-model-invocation: false` or `user-invocable: true` in your file to change this. A key without a value does not change it and gives a warning. A quoted `disable-model-invocation: 'true'` or `user-invocable: 'false'` in the imported skill is a string, not a boolean, so it does not stay; it gives a warning when neither the replacement file nor a `.prs` override sets that flag. The other quoted values (`disable-model-invocation: 'false'` and `user-invocable: 'true'`) are dropped without a warning. From a registry skill which is only the fallback for the name nothing stays, because it is not read next to your file.

A declared skill with no `SKILL.md` and no `content` in the declaration is reported as `PS049`. It is a warning, so `prs validate --strict` fails on it. Before, such a skill was written as an empty stub with only its description.

### Skills of an inherited project

When a project inherits another local project, for example `@inherit ../tool/.promptscript/project`, the skills, commands and agents of that project come from its own `.promptscript/` directory, like when it compiles alone. Skill resources and `.promptscript/shared/` files come along. A skill of the inheriting project with the same name still wins. A registry skill with the same name does not replace the inherited one.

This works only for a file that sits directly in a `.promptscript/` directory of another project inside the project root, also through a symlinked directory. Files from the registry, the Git cache or `vendor/` are not affected.

### Universal `.agents/skills/` directory

Tools like [`npx skills add`](https://www.npmjs.com/package/skills) install skills into `.agents/skills/` by default. PromptScript automatically discovers skills and commands from the `.agents/` directory.

The `universalDir` setting in `promptscript.yaml` controls this behavior:

```yaml
# Default (can be omitted) - uses .agents/
universalDir: true

# Custom directory
universalDir: '.my-agents'

# Disable auto-discovery
universalDir: false
```

Skills from `.agents/skills/` are used as a fallback after `.promptscript/skills/` but before the registry. Commands from `.agents/commands/` are merged into `@shortcuts` (explicit declarations take precedence).

A skill, command or agent file with a generated header is the output of a compile, so it is not read
as a source. A file which only mentions the marker, for example in a code block, is read like any
other.

Some targets, such as Codex, Amp and OpenClaw, write their skills to `.agents/skills/` too. A skill which is installed there is then already in its place. A skill is installed when the `SKILL.md` in that folder is its own source. `prs compile` writes, changes and deletes nothing in its folder, also with `--force`, and `prs compile --check` does not count the folder as out of date.

So compile adds no files of `.promptscript/shared/` or listed `references` there. The targets with another skill folder get the whole skill with them. Compile warns when a listed file is missing in the folder, or a shared one which a file of the skill names with `@shared/`. To have the files there too, move the folder to `.promptscript/skills/<name>`. An update by the installer does not reach it there any more.

Earlier versions have written such files into the folder. They stay, compile names them, and you can delete them.

When a `.prs` file changes such a skill, for example with `@extend skills.commit { content: ... }`, the change goes to the targets with another skill folder, such as `.claude/skills/`. The installed file does not get it. Compile gives a warning when the description or the text of the skill is another one. A change of other fields, such as `allowedTools`, has no warning. To have the change in `.agents/skills/` too, move the folder to `.promptscript/skills/commit`, delete links to the old folder and compile again. `.agents/skills/commit` is then generated from it.

## Parameterized Skills

Skills can define parameters in their YAML frontmatter, making them reusable with different configurations. Parameters use `{{variable}}` syntax for interpolation.

### Defining parameters in SKILL.md

```text
---
name: code-review
description: Review {{language}} code with {{strictness}} rules
params:
  language:
    type: string
    default: typescript
  strictness:
    type: enum
    options: [relaxed, standard, strict]
    default: standard
---

You are a {{language}} code reviewer.
Apply {{strictness}} review rules.
```

Supported parameter types: `string`, `number`, `boolean`, `enum`.

### Passing arguments in .prs

```text
@skills {
  code-review: {
    language: "python"
    strictness: "strict"
  }
}
```

When compiled, `{{language}}` becomes `python` and `{{strictness}}` becomes `strict`. Parameters not provided in `.prs` use their default values from the frontmatter.

This is the same for the body and for the text values of the frontmatter, such as `description`, `license` and `metadata`, also when the skill is imported with `@use` from a file with any name, or when a `.prs` file replaces the body of an imported skill. A value which YAML would read in another way is written in quotes. A `{{name}}` which is no parameter stays as it is written. The body of a `SKILL.md` takes only the parameters which the file declares, so a Vue or Handlebars example stays as it is, also when a parameterized `.prs` file has a parameter with that name.

When a local `SKILL.md` has the same name as an imported skill, the local file replaces the body and frontmatter. PromptScript warns about missing fields and lists missing inputs, outputs, metadata keys and allowed tools. Copy any settings you need into the local file, including `user-invocable: false` and `disable-model-invocation: true` if the imported skill restricts who can start it.

To replace only the body, leave out the frontmatter entirely. The imported `references` and `scripts` stay unless the local file supplies its own.

### Validation

The PS015 validation rule checks parameter definitions:

- Parameter types must be one of: `string`, `number`, `boolean`, `enum`
- `enum` parameters must include an `options` array
- Duplicate parameter names are flagged

## Resource Files

Any text file next to `SKILL.md` is treated as a resource file and copied to all compilation targets. This includes:

- **Data files** - `.csv`, `.json`, `.yaml`, `.txt`
- **Scripts** - `.py`, `.sh`, `.js`
- **Nested directories** - `data/stacks/react.csv` preserves the full path
- **Templates and configs** - any text-based file

Resource files maintain their relative paths. A skill that references `python3 .claude/skills/my-skill/scripts/search.py` will work because `scripts/search.py` is copied into the correct target directory.

**Security limits:**

- Files larger than 1 MB and total resources exceeding 10 MB are skipped
- Maximum 100 resource files per skill
- Symlinks (files and directories) are ignored
- Binary files (containing null bytes) are excluded
- System files (`.env`, `.gitignore`, `node_modules/`, etc.) are automatically skipped
- Path traversal attempts (`../`) are rejected

## Skills Installed by Another Tool

Some installers put a skill into `.agents/skills/<name>` and make `.claude/skills/<name>` a link to it.
PromptScript reads the skill from `.agents/skills`. It leaves the linked folder as it is, because the
tool finds the skill there already, and `prs compile` and `prs diff` name the folder.

When a file of the skill is missing there, or is not what PromptScript would write for the target, for
example after an `@extend` of the skill, both commands warn, and `--check` fails. In a `SKILL.md` the
marker in its place, the configured header, line endings and the layout of Prettier do not count. In
another file only line endings and the line `<!-- from: ... -->`, which some targets have above a
reference file, do not count, so also another layout is another content. Replace the link with a folder
if you want PromptScript to write it.

When PromptScript wrote the folder before it became a link, `prs compile --check` and `prs diff --check`
ask for one more compile. It takes the old files out of `.promptscript-generated.json`.

The folder which the link leads to can also be written by PromptScript, for example when the project has
the targets `claude` and `codex`. When no target of the run writes the skill there any more, the compile
stops before it changes anything and names the link. Delete the link and compile again. A run with
`--target claude` stops too, because it does not write the skill for `codex`. Compile without `--target`
to keep the link.

With `output.manifest: false` there is no list of the files which compile wrote. A script or another file
beside a `SKILL.md` in the folder which the link leads to can then be yours. When its text differs from
your source, compile stops and names it, unless you use `--force`.

This is for a link to the folder of the same skill, below a `skills` folder of the same output
directory, written in the same letter case as on the disk. A link into the output folder of another
build does not count. Any other link in an output path still stops the compile.

When a target also writes the folder which the link leads to, an installed `SKILL.md` stays there as it
is. When a `.prs` file changes its description or text, compile gives one warning, for the real folder,
and `--check` passes. A change of other fields, such as `allowedTools`, has no warning.

## Best Practices

### Commit skills to version control

Local skills in `.promptscript/skills/` should be committed to git. They're part of your project's AI configuration, just like `.promptscript/*.prs` files.

### Keep `.prs` declarations minimal

When using local skills, the `.prs` file only needs metadata - the content comes from `SKILL.md`:

```promptscript
# ✅ Good - content loaded from SKILL.md automatically
@skills {
  my-skill: {
    description: "Does something useful"
  }
}

# ❌ Unnecessary - duplicates SKILL.md content
@skills {
  my-skill: {
    description: "Does something useful"
    content: """
      ... 200 lines of instructions ...
    """
  }
}
```

### Use relative paths in skill instructions

Skills should reference their resource files using the target's skill path:

```markdown
<!-- In SKILL.md -->

Run the search tool:
python3 .claude/skills/my-skill/scripts/search.py "query"
```

For cross-target compatibility, consider parameterizing the path or documenting the convention.

## Skill Dependencies

Skills can declare dependencies on other skills using the `requires` field:

```text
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

The PS016 validation rule checks that:

- Required skills exist in the same `@skills` block
- No self-referencing requires
- No circular dependencies

## See Also

- [Shared Resources](shared-resources.md) - Share files across all skills
- [Skills & Local Memory](../examples/skills-and-local.md) - Example of `@skills` with inline content
- [Multi-File Organization](multi-file.md) - Organizing `.prs` files with `@use` imports
- [Build Your Registry](registry.md) - Publishing and consuming registry packages
