# What Is New in 2.0

2.0 keeps your text as you wrote it, shows shorter diffs, and adds a hook, a text block for triple
quotes and new model checks. This page shows what you get. The
[upgrade guide](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md) lists what can break and how to update.

The parts with the note "Since 1.30.0" are not new for you when you use 1.30 already.

## Your Text Stays as You Wrote It

A text block in `@standards` can hold paragraphs, lists, tables and code:

````promptscript
@meta { id: "shop" syntax: "1.6.0" }

@identity { """You work on the shop API.""" }

@standards {
  errors: """
    Return early:

    ```ts
    if (!user) {
      return notFound();
    }
    ```
  """
}
````

In `CLAUDE.md` it is one entry, with the code inside:

````markdown
## Code Style

- Return early:

  ```ts
  if (!user) {
    return notFound();
  }
  ```
````

1.x printed internal lines such as `- type: TextContent` around this text. Many smaller cases of
the same kind are fixed too, for example indented code in `@knowledge`, which lost its indentation.

## Errors You Can Read

A missing `}` at the end of a file gave this in 1.x:

```text
✗ Expecting token of type --> RBrace <-- but found --> '' <--
  at .promptscript/project.prs:-1:-1
```

Now the error says what is missing, where, and has its code in front:

```text
✗ PS2000: Missing "}" for the "{" on line 6. The file ends inside the block.
  at .promptscript/project.prs:7:27
```

One missing comma is one error now, before it could be three. The page
[Diagnostic Codes](https://getpromptscript.dev/reference/diagnostics/index.md) says for each code what it means and what to do.

## Skill Examples Are in the Skill File

`examples` of a skill were checked, but most skill files did not have them. Now each target that
writes a skill file prints them after the instructions:

```promptscript
@meta { id: "shop" syntax: "1.6.0" }

@skills {
  commit: {
    description: "Write a commit message"
    content: "One line, imperative mood."
    examples: {
      fix: {
        input: "Repaired the login redirect"
        output: "fix(auth): keep the redirect after login"
      }
    }
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEHBzM0MwXACe7DIUkyAjBQBsFAAxKAvlNbnucANbQocYecGCWJEhCyTgT54LHxGagg0LAg2LRAAdSCOQSFXdyxBPjg4DABzGBkfZxZ2Tk9pEAB5VhhBKAgyulEyGGpsCAA3cpJmZjEKbNZfQSJScngvHN9ITUce3t8qtABXQpkAJRhMCGoYMUFccqhmdKrBdbE1mEYsbqnfZnm5hfAIQgAKDHmcAEpJaxgVrZxyo5OZziYA41AqeyqFymZkmzhhcPMJhAJgAugwCtQVPh+mRKDR6CAWrQwqx8NpkUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

See [Examples Inside @skills](https://getpromptscript.dev/guides/examples/index.md#examples-inside-skills).

## Shorter Diffs and a Check for CI

`prs diff` compares lines by their text. One new rule at the top of a list is one line now, before
it was the whole list:

```text
~ CLAUDE.md (modified)

  + - Write tests first
```

Since 1.30.0: with `--check` it exits with 1 when a generated file is out of date, and changes no file:

```bash
prs diff --check
```

The [CI guide](https://getpromptscript.dev/guides/ci/index.md) shows it in a job.

## Your Permission Rules Stay

When `promptscript.yaml` has `settings` for Claude Code, the `allow`, `ask` and `deny` rules which
are already in `.claude/settings.json` are kept, and the ones from the config are added:

```yaml
targets:
  - claude:
      settings:
        permissions:
          allow: ['Bash(npm test)']
```

A file which already allows `Bash(git status)` has both rules after the compile. 1.x replaced the
list.

## MCP Servers With Limits and Timeouts

`enabledTools`, `disabledTools`, `disabled` and `timeoutMs` of a server in `@mcpServers` were copied
into each MCP file with these names, and many tools do not know them. Now each file has the names
which its tool documents. Two names can stay as they are: `timeoutMs` when no other name is known, and
`disabledTools` for Windsurf. Its documentation does not confirm this name, so `prs compile` warns:

```promptscript
@meta { id: "shop" syntax: "1.6.0" }

@mcpServers {
  github: {
    transport: "http"
    url: "https://mcp.example.com/github"
    enabledTools: ["search", "read_file"]
    timeoutMs: 20000
  }
}

@agents {
  reviewer: {
    description: "Reviews pull requests"
    tools: ["Read", "mcp__github"]
    mcpServers: ["github"]
    content: "Review the diff."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEHBzM0MwXACe7DIUkyAjBQBsFAAxKAvlNbnejNAGUY1AG724w84MEBzCLgCuAI0lgN3dBLGoMVjg0ZmosLRAcLCxFEGD3H2ooeMTkuEQAenySawoiUnIYChYSfK9fPxk0wU4MP1gxABVmZig8wWQZOBgMakYcGTppEGphsQB9SFgZAF0mrAg+Zh8sAFk+gCZDI+NWdzNWc8sMD04sFyDTwRmHCBgAd3tAprF4RmoINDrNjxABKMBe7xcaB8UCgTxgAEcfPA7o1Hu4sN1epIBiAwRgxBMpsU0HM5nUcP4Vk0SXZHM4cTIKVSQKt0YIWOxbqDwa83qEcDBBGIIGAwBQ0WdzCYQCZlgxbtQVPgymRKDR6CAnLQIGx8NpZUA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The servers of Codex are in `.codex/config.toml` now. 1.x wrote `.codex/mcp.json`, which Codex does
not read:

```toml
[mcp_servers.github]
url = "https://mcp.example.com/github"
enabled_tools = ["search", "read_file"]
startup_timeout_sec = 20
tool_timeout_sec = 20
```

A Claude agent which names the server gets only its enabled tools. 1.x gave it all of them:

```yaml
tools: ['Read', 'mcp__github__search', 'mcp__github__read_file']
```

When the file of a tool has no place for a limit, `prs compile` warns and says what to do. See
[@mcpServers](https://getpromptscript.dev/reference/language/index.md#mcpservers).

## Compile Knows Its Own Files

`prs compile` writes `.promptscript-generated.json` now, a list of the files which it generated. With
it, compile can:

- write `.mcp.json` and other JSON files again after you change the source. 1.x stopped at them by
  default, because JSON has no place for a marker
- remove the files of a target, skill or agent which you removed, and keep the ones you edited
- keep your own file in a generated skill folder

Commit the list with the generated files. `output.manifest: false` turns it off, but not with
`output.markers: none`. The upgrade guide says what to do at the
[first compile](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md#compile-writes-a-manifest-of-its-files).

The TOML files of Codex agents and Gemini commands have a marker now, so compile also writes them
again without `--force`.

## A Hook for Each User Message

Since 1.30.0. The event `user-prompt-submit` runs a command each time the user sends a message. Use it
to remind the agent of the current goal in a long session:

```promptscript
@meta { id: "shop" syntax: "1.6.0" }

@identity { """You work on the shop API.""" }

@hooks {
  remind: {
    event: "user-prompt-submit"
    command: ["cat", ".promptscript/goal.txt"]
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMEEQAJokEAdEHBzM0MwXACe7DIUkyAjBQBsFAAxKAvlNbnu4zlghYVw6SBkyAmswCuggO7NqAa0E2QVwYZXk0QQBBAAUASQoXZxBBMwtWbnlmfzhhc0FBahgSCFYJPNYCgpgANxstEA84GGoAWhpmMixWuA8AIxKsF0qqlhISDDLJZBlGbBk6JypqTrQsOEZqCDWAegBzZgwoCixCIZAAXXzU8xMQEwuGG2oVfCJSchhl+hA62gg2PhtPcgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Claude Code, Factory and Codex give the output to the model. The table in
[User prompt hooks](https://getpromptscript.dev/features/automation/index.md#user-prompt-hooks) shows the other tools.

## Current Models, and a Check of Their Options

The catalog has the current Claude, GPT and Gemini models. Short names point to the new releases, so
`model: "opus"` is written as `Claude Opus 5.6` for GitHub Copilot.

`prs validate` warns when a prompt sets an option which its model rejects:

```text
PS042: Prompt "reply": claude-opus-5-6 rejects temperature
```

It also names models which are deprecated or retired. See the
[model catalog](https://getpromptscript.dev/reference/models/index.md).

## Text With Triple Quotes

Since 1.30.0. A text with `"""` in it, such as a Python docstring, goes into a block with four quotes.
It needs syntax `1.7.0`:

````promptscript
@meta { id: "docstrings" syntax: "1.7.0" }

@skills {
  docstrings: {
    description: "Write Python docstrings"
    content: """"
      Every public function has a docstring:

      ```python
      def area(r: float) -> float:
          """Return the area of a circle."""
          return 3.14 * r**2
      ```
    """"
  }
}
````

See [Text That Holds Triple Quotes](https://getpromptscript.dev/reference/language/index.md#text-that-holds-triple-quotes).

## Stricter Rules for Registries and Skills

- **Trusted hosts.** A project config can send a value of your environment, such as a registry token,
  only to hosts which you trust. The big public Git hosts are trusted already. See
  [trusted hosts](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md#registry-variables-go-only-to-trusted-hosts).
- **Links.** A symlink of your project has to stay inside its Git repository. See
  [links of project files](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md#links-of-project-files-stay-in-the-repository).
- **Seals.** `sealed: true` also keeps other frontmatter keys of a skill, such as `hooks` and
  `metadata`, and it holds for a local skill with the same name. See
  [seals](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md#a-seal-holds-for-a-local-skill).
- **Policies.** `prs validate` and `prs check` report more changes of a protected skill, and they know
  a file by the registry it comes from. See
  [policies](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md#policies-know-a-registry-file-by-its-registry-name).

A project which passed before can stop or get new findings. The linked parts say what to do.

## A Better Playground

The [playground](https://getpromptscript.dev/playground/) runs the compiler in your browser:

- The output is grouped by target. When two targets write the same file, it tells which one wins
  (since 1.30.0).
- You can rename and delete files, and undo a delete.
- Completion knows all blocks of the language and writes a small example for each.
- **Share** puts your project behind the `#` of the link, so it is not sent to the server. Large
  projects work too, and old links still open.
- Your last edit comes back when you open the page again.
- With `prs serve`, a failed save, rename or delete tells you which file and why.
- When a file changes on the disk while you have unsaved text in it, the playground keeps your text
  and asks which version to use.

## Also New

- `prs import` keeps the headings of the imported file (since 1.30.0). See [Heading Text](https://getpromptscript.dev/guides/import/index.md#heading-text).
- `prs pull` prints the real error when a registry cannot be read, for example a refused login. 1.x
  said `Not found in registry`.
- `prs validate` names the real line of a finding inside a text block.
- `maxThreads` and `maxDepth` of the `codex` target work now. 1.x wrote them where Codex ignores
  them. See [Codex](https://getpromptscript.dev/reference/formatters/codex/index.md).
- `prs fmt` keeps comments in `@meta` where they are, and reads files with a byte order mark
  (since 1.30.0).
- `@extend` can change a skill which is only a `SKILL.md` file in your project. See
  [Skills Found on Disk](https://getpromptscript.dev/guides/skill-overlays/index.md#skills-found-on-disk).
- A warning tells you when a target leaves out the `inputs` and `outputs` of a skill. See
  [Skill Contracts](https://getpromptscript.dev/guides/skill-contracts/index.md#target-support).

All changes are in the
[changelog](https://github.com/mrwogu/promptscript/blob/main/CHANGELOG.md).

## Update

Follow the [upgrade guide](https://getpromptscript.dev/guides/upgrade-1-29-to-2-0/index.md). It starts with a check which shows if one of the
breaking changes affects your project.