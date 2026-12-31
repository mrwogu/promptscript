---
title: What Is New in 2.1
description: What you get when you update PromptScript from 2.0 to 2.1 - entries for some tools, help while you write in VS Code, a move from Ruler, and checks of all files of a skill.
---

# What Is New in 2.1

2.1 helps you while you write. The editor shows errors and suggestions, an entry can go to only some of
your tools, and the security scan reads all text files of a skill.

The language has no breaking change. [Update](#update) names two things to look at. When you come from 1.x, read [What Is New in 2.0](whats-new-2-0.md) first.

## An Entry for Some Tools Only

Most rules are for every tool, but some are not. With `onlyFor` you name the targets which get an
entry. It needs syntax `1.8.0`:

```promptscript
@meta {
  id: "checkout-service"
  syntax: "1.8.0"
}

@skills {
  release-notes: {
    description: "Write release notes from merged pull requests"
    onlyFor: ["claude"]
    content: "List the user-facing changes first."
  }
}

@guards {
  api-tests: {
    applyTo: ["src/api/**"]
    onlyFor: ["claude", "github"]
    content: "Write a contract test for each new route."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJFMcMRgGtmAVywBaODGoA3CIxjyxEuAE92GQrPkBGCgA4KABhOsAvmLHc4y6FBwwqaC1DCwGDqarMwccLKi4hKCUvCM1BBoWBBstiAA6hkcoeEwkTCCMXGCYNTMJIJ81ADmMFKCaGpQUCUAjmrwWHDuyYJsUOYAYszUssjyjFAYaqnyALohEizsnFh5ADIQcFiCuBVqOtSaYBiMEKzNgow4GA-wNRC0WBQjgl6e3lY3Gaagw1CkQUSEgwaAgmjiQwSm0EMPI5gAKsw5vI4NRGAB6GEQfEAKhJ62R4ymM2xTCWK2MIDochAzQguDUACMKUktmwOOw8oV2RUhNssNRbicETUZoIys9KjAAO6hdQcH4gEL-DwgDxrBi7ajmfBEUjkGBUWhMkB6XRwHKsfB2PVAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

With the targets `claude` and `github`, `prs compile` writes the skill for Claude Code only, and the
guard for both:

```text
.claude/rules/api-tests.md
.claude/skills/release-notes/SKILL.md
.github/instructions/api-tests.instructions.md
```

It works for guards, skills, agents, shortcuts, commands, MCP servers and hooks. In a `SKILL.md`, agent
or command file the field is `only-for`. Some tools read the files of another tool, and then compile
warns. So use it to choose where an entry is written, not to hide it. See
[Entries for Some Targets](../reference/language.md#entries-for-some-targets).

## Help While You Write

The [VS Code extension](vscode.md) had colours only. Now it has its own copy of the parser and the
validator, and it helps you with the file which is open:

- errors and warnings while you type, with the code of the rule and its suggestion
- suggestions for blocks, fields and values, with a snippet and a short text
- **Format Document**, which writes the same form as `prs fmt`
- an outline of the blocks, skills, agents, commands, guards and prompts
- go to definition for a local `@use` or `@inherit`, and for the names behind `@extend` and
  `@override`
- all references of a name in the file, and a short text when you hover a block or a field

You do not need the CLI for it. The extension starts no program of your project, does not use the
network and sends no telemetry. On vscode.dev you get the highlighting only.

The editor of the [playground](https://getpromptscript.dev/playground/) suggests the same things, so you
can try it without installing anything.

## Move a Whole Project

`prs migrate` reads more than single instruction files. From these tools it takes the whole project:

| Tool                           | What is taken                                         |
| ------------------------------ | ----------------------------------------------------- |
| [Ruler](migrate-from-ruler.md) | Rules, skills, subagents, MCP servers and the targets |

See first what it would write, then run it:

```bash
prs migrate --static --dry-run
prs migrate --static
```

It does not change the files of the other tool. What PromptScript cannot write in the same way is left
out, and a warning names it. `CLAUDE.md`, `AGENTS.md`, GitHub Copilot and Cursor rules work as before,
see [Import Existing Instructions](import.md).

A second `prs migrate --static` which would change its files stops now and names them. Use `--force` to
replace them, or `--backup` to keep a copy.

## The Scan Reads All Text Files of a Skill

A skill is more than its `SKILL.md`. `prs validate` and `prs compile` scan its reference texts and
scripts too:

```text
Errors (1):
  ✗ PS014: Line 3 of "references/guide.md" of the skill "notes": Zero-width characters detected: Zero Width Space (U+200B)

Security notes on skill files (1):
  ⚠ PS010: Line 2 of "scripts/fetch.sh" of the skill "notes": Insecure HTTP URL detected: http://docs.example.com/style
```

A note is something which is often normal in such a file. It is printed, and `--strict` does not fail
because of it. The scan looks for known patterns. It does not tell if a script is safe to run. The table
in [Files of a skill](security.md#files-of-a-skill) shows what each rule does.

## Skills Which Another Tool Has Installed

An installer such as `npx skills` can put a skill into `.agents/skills/` and make the folder in
`.claude/skills/` a link to it. Compile leaves such a folder as it is and says so:

```text
  ℹ Kept linked skills in .claude/skills, the tool reads them from .agents/skills: notes
```

When the skill behind the link is not what your project would write, you get a warning. See
[Skills Installed by Another Tool](local-skills.md#skills-installed-by-another-tool).

## Errors at the Right Place

A field without a colon is one error now, at the line of the field:

```text
✗ PS2000: Expected ":" and a value after "applyTo".
  at .promptscript/project.prs:5:5
```

`prs explain` tells where a value really comes from, also when it came through several imports or when a
later statement took it away. A registry file has its registry name there, such as `@org/base`. See
[prs explain](../reference/cli.md#prs-explain).

## Also New

- A list, number or map in the `metadata` of a `SKILL.md` gives a warning with the file, the line and
  the key, and the compile goes on.
- A `.skillignore` can be a link to a file in the same Git repository.
- The short `AGENTS.md` which GitHub Copilot gets next to its main file gives no warning any more when
  another target writes its own `AGENTS.md`.
- `prs diff` does not say that all files are up to date when a script has another executable bit.
- The playground does not write a second colon or brace when the next line has one already.

All changes are in the [changelog](https://github.com/mrwogu/promptscript/blob/main/CHANGELOG.md).

## Update

```bash
npm install -g @promptscript/cli@latest
prs validate --strict
prs compile --dry-run
```

Two things to look at:

- The scan can have new findings in the reference texts and scripts of your skills. Read the file first.
  For an imported skill which is fine, [exclude the rule](security.md#files-of-a-skill) for the commit
  which you have read.
- When you vendor a registry in a nested group, such as `gitlab.com/group/team/base`, the next
  `prs vendor sync` moves its copy to another folder. An older version cannot read it there, so update
  the whole team and the CI together.
