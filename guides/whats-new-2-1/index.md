# What Is New in 2.1

2.1 helps you while you write. The editor shows errors and suggestions, an entry can go to only some of
your tools, and a project of Ruler or rulesync moves with one command.

The language has no breaking change. [Update](#update) names what to look at. When you come
from 1.x, read [What Is New in 2.0](https://getpromptscript.dev/guides/whats-new-2-0/index.md) first.

## Help While You Write

The [VS Code extension](https://getpromptscript.dev/guides/vscode/index.md) had colours only. Now it has its own copy of the parser and the
validator, and it helps you in each `.prs` file:

- errors and warnings while you type, with the code of the rule and its suggestion
- suggestions for blocks, fields and values, with a snippet and a short text
- **Format Document**, which writes the same form as `prs fmt`
- an outline of the blocks, skills, agents, commands, guards and prompts
- go to definition for a local `@use` or `@inherit`, and for the names behind `@extend` and
  `@override` which are in the same file
- all references of a name in the file, and a short text when you hover a block or a field

In a workspace which you trust it also looks at the project of the file:

- an error for an import whose file does not exist, and a warning for an `@extend` without a target
- go to definition for an import from a registry or an alias, and for a folder of skills
- the hover of a field tells which file and line sets its value, when more than one place has it

You do not need the CLI to write. A repository which `prs` has not fetched yet stays unknown to the
editor, and it says nothing about it. The extension starts no program of your project, does not use the
network and sends no telemetry. On vscode.dev you get the highlighting only.

The editor of the [playground](https://getpromptscript.dev/playground/) suggests the same things, so you
can try it without installing anything.

## An Entry for Some Tools Only

Most rules are for every tool, but some are not. With `onlyFor` you name the targets which get an
entry. It needs syntax `1.8.0`, which you write yourself, `prs upgrade` does not set it:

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
guard for both. These are all files of this example:

```text
.claude/rules/api-tests.md
.claude/skills/promptscript/SKILL.md
.claude/skills/release-notes/SKILL.md
.github/copilot-instructions.md
.github/instructions/api-tests.instructions.md
.github/skills/promptscript/SKILL.md
.promptscript-generated.json
CLAUDE.md
```

The `promptscript` skill is for your agent, and `.promptscript-generated.json` is the list of the files
which compile wrote.

It works for guards, skills, agents, shortcuts, commands, MCP servers and hooks. In a `SKILL.md`, agent
or command file the field is `only-for`. Some tools read the files of another tool, and then compile
warns. So use it to choose where an entry is written, not to hide it. See
[Entries for Some Targets](https://getpromptscript.dev/reference/language/index.md#entries-for-some-targets).

## Move a Whole Project

`prs migrate` reads more than single instruction files. From these tools it takes the whole project:

| Tool                                 | What is taken                                         |
| ------------------------------------ | ----------------------------------------------------- |
| [Ruler](https://getpromptscript.dev/guides/migrate-from-ruler/index.md)       | Rules, skills, subagents, MCP servers and the targets |
| [rulesync](https://getpromptscript.dev/guides/migrate-from-rulesync/index.md) | The same, and commands, hooks and permissions         |

See first what it would write, then run it:

```bash
prs migrate --static --dry-run
prs migrate --static
```

An entry which the other tool gives to some tools only gets `onlyFor`. When a target cannot write the
limits of a subagent, such as its list of tools, this target does not get the subagent, and a warning
names it. The command does not change the files of the other tool. What PromptScript cannot write in the
same way is left out, and a warning names it. `CLAUDE.md`, `AGENTS.md`, GitHub Copilot and Cursor rules
work as before, see [Import Existing Instructions](https://getpromptscript.dev/guides/import/index.md).

A second `prs migrate --static` which would change its files stops now and names them. Use `--force` to
replace them, or `--backup` to keep a copy.

## The Scan Reads All Text Files of a Skill

A skill is more than its `SKILL.md`. `prs validate` and `prs compile` scan all its text files up to 1 MB,
also reference texts and scripts. This is a part of what `prs validate` prints:

```text
Errors (1):
  ✗ PS014: Line 3 of "references/guide.md" of the skill "notes": Zero-width characters detected: Zero Width Space (U+200B)

Security notes on skill files (1):
  ⚠ PS010: Line 2 of "scripts/fetch.sh" of the skill "notes": Insecure HTTP URL detected: http://docs.example.com/style
```

A note is something which is often normal in such a file. It is printed, and `--strict` does not fail
because of it. The scan looks for known patterns. It does not tell if a script is safe to run. The table
in [Files of a skill](https://getpromptscript.dev/guides/security/index.md#files-of-a-skill) shows what each rule does.

## Skills Which Another Tool Has Installed

An installer such as `npx skills` can put a skill into `.agents/skills/` and make the folder in
`.claude/skills/` a link to it. Compile leaves such a folder as it is and says so:

```text
  ℹ Kept linked skills in .claude/skills, the tool reads them from .agents/skills: notes
```

When the skill behind the link is not what your project would write, you get a warning.

Compile also adds nothing to a skill which is installed in `.agents/skills/`. When a file is missing
there which your project would add, a warning names it. There is also a warning when your `.prs` file
changes the text or the description of such a skill, because the installed file does not get the change.
See [Skills Installed by Another Tool](https://getpromptscript.dev/guides/local-skills/index.md#skills-installed-by-another-tool).

## Errors at the Right Place

A field without a colon is one error now, at the line of the field:

```text
✗ PS2000: Expected ":" and a value after "applyTo".
  at /home/me/shop/.promptscript/project.prs:5:5
```

The error for an import which leads nowhere has the line of the import, also for a registry and for
`@inherit`:

```text
✗ PS2001: File not found: /home/me/shop/.promptscript/rules/tests.prs
  at /home/me/shop/.promptscript/project.prs:3:1
```

With `--format json` the place is in `location`. A wrong field in an agent file is named with what is
expected there:

```text
Agent field mcpServers must be a list of MCP server names, found a mapping as item 1
```

`prs explain` tells where a value really comes from, also when it came through several imports or when a
later statement took it away. A registry file has its registry name there, such as `@org/base`. See
[prs explain](https://getpromptscript.dev/reference/cli/index.md#prs-explain).

## Also New

- A list, number or map in the `metadata` of a `SKILL.md` gives a warning with the file, the line and
  the key, and the compile goes on.
- The short `AGENTS.md` which GitHub Copilot gets next to its main file gives no warning any more when
  another target writes its own `AGENTS.md`.
- A file of yours which only mentions the marker of generated files is not taken for a generated one.
  `prs compile` asks before it replaces the file, or needs `--force`.
- `prs compile` also does not replace a JSON prompt bundle which you edited without your yes or `--force`.
- With `markers: none`, when the original of a skill is gone, its copy stays until you say yes or use
  `--force`. A copy which you changed always stays, unless `--force` writes a skill of the same name
  over it.
- `@context` can have an `architecture` field and a `## Architecture` heading in its text. Both are
  written.
- The warning about an `AGENTS.md` which is too long for Codex has the size before the cut.
- A quoted `disable-model-invocation: 'true'` or `user-invocable: 'false'` in an imported skill is a text
  and has no effect when your own `SKILL.md` replaces the skill. Now a warning says so.
- `prs diff` does not say that all files are up to date when a script has another executable bit.
- The playground does not write a second colon or brace when the next line has one already.

All changes are in the [changelog](https://github.com/mrwogu/promptscript/blob/main/CHANGELOG.md).

## Update

```bash
npm install -g @promptscript/cli@latest
prs validate --strict
prs compile --dry-run
```

Look at these:

- Update the whole team and the CI before a project uses `onlyFor`, also when `prs migrate` writes it. 2.0.x
  warns about the syntax version and writes such an entry for every target. When a hook has `onlyFor`, its
  compile stops with `PS034`.
- The scan can have new findings in the reference texts and scripts of your skills. Read the file first.
  For an imported skill which is fine, [exclude the rule](https://getpromptscript.dev/guides/security/index.md#files-of-a-skill) for the commit
  which you have read.
- An `http://` address in such a file is a new `PS010` note. It is printed, and `--strict` does not fail
  because of it.
- Compile no longer writes anything into the folder of an installed skill in `.agents/skills/`: it gets
  no `@shared/` files and no listed references there, and files which 2.0.x has written stay until you
  delete them.
- When `.skillignore` is a link, its target has to be in the same Git repository. Without a repository it
  has to be in the same project or registry folder. Another link, or a file which cannot be read, is an
  error now.
- When your project has a hook for `pre-terminal-command` and the target `cursor`, `prs compile` changes
  `.cursor/hooks.json`. The matcher is now `Shell|run_terminal_cmd`, so the hook also runs when Cursor
  calls the tool `Shell`. A matcher of your own stays. Commit the file.
- Cursor with `version: full` has the reference files of a skill only in the folder of the skill, not in
  `.cursor/rules/project.mdc` too. So `prs compile` can make this file shorter.
- When you vendor a repository whose address has more parts than `host/owner/repo`, such as
  `gitlab.com/group/team/base`, the next `prs vendor sync` moves its copy to another folder. An older
  version cannot read it there, so update the whole team and the CI together.