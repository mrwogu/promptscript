---
title: Hooks and Workflows
description: Define portable agent lifecycle hooks, reusable workflows, and repository compilation automation.
---

# Hooks and Workflows

PromptScript supports three automation layers:

1. `@hooks` runs commands during target-native agent lifecycle events.
2. `@workflows` packages repeatable agent procedures.
3. `prs hooks install` recompiles PromptScript when source files change and protects generated files.

These layers solve different problems and can be used together.

Both `@hooks` and `@workflows` use canonical object bodies. See
[Block Shapes](../reference/block-shapes.md) for their shape diagnostics,
merge behavior, and complete examples.

## Lifecycle Hooks

The `@hooks` block requires syntax `1.4.0`:

```promptscript
@hooks {
  validate-types: {
    event: "post-tool-use"
    matcher: "Edit|Write"
    script: {
      path: ".promptscript/scripts/validate.py"
      interpreter: "python3"
      args: ["--strict"]
    }
    cwd: "project"
    timeoutMs: 120000
    statusMessage: "Checking TypeScript"
    continueOnFailure: false
    enabled: true
  }
}
```

### Target-specific behavior

Keep a portable executable as the default, then override only the fields that
differ on a host. A target can replace the executable with its own `command`:

```promptscript
@hooks {
  terminal-policy: {
    event: "pre-terminal-command"
    command: ["node", ".promptscript/scripts/check-terminal.mjs"]
    targets: {
      factory: {
        command: ["node", ".promptscript/scripts/check-factory.mjs", "--strict mode"]
      }
      vscode: {
        matcher: "custom_terminal_tool"
      }
      github: {
        enabled: false
      }
    }
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH34cZmYAa2VAqwUYahIIVgwoAFo0ZigIRkcw6uDgmAA3TiwUkBoYFo56xuaW3RIMTzz+nWYSRc8w5AjWZikIunCQKlcyU0ZqCDQsAHo4S+vTW8YcGEZyqbqGpqgKEgAVnAIgBdOLBETUdTCOC9cH9MAYRhYZjUHq8PqrfoLJahXg7EB7A4gI4RU7rG4PK43e6PSkvN4fFqI5Goxz-IGHY4tFpwLBXZG8Ej7GCg+HBQo1VaDB4iuFSrGLLCvOpjRhuPnrAD60x+zR1ZSgKyxkqxvHUJhwbgARvKzQMmtbYHjEVA4KKFRL4abeJL8iB8iCGCM0fgiKRyDBTvQQMNaBA2PhUgGgA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Supported override fields are `event`, `command`, `script`, `matcher`,
`timeoutMs`, `statusMessage`, `continueOnFailure`, `enabled`, and `cwd`.
Defining one of `command` or `script` replaces the base executable for that
target only. Defining neither inherits the base executable, while defining both
is rejected. Target commands and scripts use the same interpolation, path,
interpreter, and argument validation as the base hook. A disabled target
override emits no hook.

### Portable Events

| Event                  | Purpose                              |
| ---------------------- | ------------------------------------ |
| `pre-terminal-command` | Run before a terminal command        |
| `pre-tool-use`         | Run before a tool invocation         |
| `post-tool-use`        | Run after a tool invocation          |
| `session-start`        | Initialize an agent session          |
| `setup`                | Run setup behavior at session start  |
| `user-prompt-submit`   | React to a message from the user     |
| `subagent-start`       | Prepare delegated agent work         |
| `notification`         | React to target notifications        |
| `stop`                 | Run final checks when an agent stops |

Formatters map portable event names to target-native hook systems. Nine
built-in targets emit project-level lifecycle hooks, with a separate compatible
VS Code Agent output when requested.

| Target         | Generated hook file                      | Notes                                      |
| -------------- | ---------------------------------------- | ------------------------------------------ |
| Factory Droid  | `.factory/hooks.json`                    | PascalCase events, seconds                 |
| GitHub Copilot | `.github/hooks/promptscript.json`        | Version 1, lower camelCase, seconds        |
| Claude Code    | `.claude/settings.json`                  | PascalCase events, seconds                 |
| Cursor         | `.cursor/hooks.json`                     | Version 1, lower camelCase, seconds        |
| Codex          | `.codex/hooks.json`                      | PascalCase events, seconds                 |
| Gemini CLI     | `.gemini/settings.json`                  | PascalCase events, milliseconds            |
| Windsurf       | `.windsurf/hooks.json`                   | Event-specific entries, native working dir |
| Grok Build     | `.grok/hooks/promptscript.json`          | PascalCase events, seconds                 |
| OpenCode       | `.opencode/plugins/promptscript.ts`      | Generated plugin, tool events only         |
| VS Code Agent  | `.github/hooks/promptscript-vscode.json` | PascalCase events, matcher ignored         |

Hooks are emitted only in target versions listed by the capability matrix:
GitHub, Factory, Gemini, Windsurf, Codex, and OpenCode support `multifile` and
`full`; Claude, Cursor, and Grok support only `full`. `simple` mode reports
`PS4002` when hooks are enabled because it cannot emit additional files. Target
adapters also report `PS4002` when an event, matcher, `statusMessage`, or
`continueOnFailure` value has no native equivalent.

`pre-terminal-command` supplies deterministic native defaults instead of
requiring one portable matcher to use several host vocabularies. A target
override can replace the default through `matcher` when a host exposes a
different terminal tool name.

Every native adapter adds a trailing
`# promptscript-generated:<hook-id>` shell comment to generated commands.
A named build writes `# promptscript-generated:build:<build>:<hook-id>` so
two builds that share a settings file keep each other's hooks. PromptScript
uses this marker to replace or remove only the entries of the active compile
when a native JSON hook file also contains user settings or hooks. Unmarked
entries and top-level user settings remain untouched. Older `prs` versions do
not recognize the build-scoped marker, so a project should stay on one `prs`
version after the upgrade. A named build takes over a legacy unscoped hook
with the same name. When no other configured writer can write that file, it
also takes every other unscoped hook left by an older named build.

VS Code Agent Hooks are separate from GitHub Copilot CLI and cloud-agent hooks.
PromptScript emits the VS Code file only when a hook contains a `vscode`
target override. VS Code uses PascalCase events and currently ignores matcher
values, so commands that need exact tool filtering must inspect `tool_name` and
`tool_input` themselves. VS Code uses camelCase fields such as
`tool_input.filePath`, unlike Claude Code's `tool_input.file_path`.

### OpenCode Plugin Coverage

OpenCode has no JSON hook contract, so PromptScript generates a project-local
plugin at `.opencode/plugins/promptscript.ts` instead. The plugin maps
`pre-tool-use` to `tool.execute.before` and `post-tool-use` to
`tool.execute.after`, filters by matcher, resolves the project root from the
OpenCode plugin context, enforces `timeoutMs` with a 30-second default, and
passes a byte-bounded JSON payload on stdin with the tool name, arguments,
session ID, call ID, and timestamp (plus the tool result on `post-tool-use`).
Hook commands start asynchronously, so they do not delay tool execution.
Timeouts terminate a command with `SIGTERM`, then `SIGKILL` after a grace
period. Recompilation rewrites only the PromptScript-owned plugin file, never
sibling user plugins.

OpenCode plugin coverage has audited limits that PromptScript does not claim
beyond:

- MCP tool calls may not trigger tool execution hooks.
- Some subagent paths have missed plugin hooks in reported versions.
- Failed tool calls have no dedicated `tool.execute.error` event, so a hook
  cannot observe failures through the post event.
- Tool hook input exposes no model or agent context. Generated payloads omit
  those unavailable fields and compilation reports `PS4002`.
- Only `pre-tool-use` and `post-tool-use` are emitted; session, setup,
  subagent, notification, stop, and terminal command events are reported with
  `PS4002` and omitted.
- OpenCode tool names are lowercase (`edit`, `write`, `bash`), so matchers
  authored for Claude-style names need a target override.

### Portable Repository Scripts

Use `script` when one checked-in program should run across every native target:

```promptscript
script: {
  path: ".promptscript/scripts/validate.py"
  interpreter: "python3"
  args: ["--strict"]
}
cwd: "project"
```

Each hook requires exactly one of `command` or `script`. A portable script:

- Must be under `.promptscript/scripts/` and use forward slashes.
- Must exist as a regular file when compiled.
- Cannot escape the scripts directory through `..` traversal or a symlink.
- Uses an explicit interpreter: `python3`, `python`, `node`, `deno`, `bun`,
  `ruby`, `php`, `perl`, `bash`, `sh`, `zsh`, `pwsh`, or `powershell`.
- Preserves every value in `args` as one argument, including spaces and shell
  metacharacters.

A target override can select a different repository script while retaining the
base event and other options:

```promptscript
targets: {
  github: {
    script: {
      path: ".promptscript/scripts/validate-github.py"
      interpreter: "python3"
      args: ["--strict mode"]
    }
  }
}
```

Enabled target-only scripts are checked by both Node and browser compilers.
Scripts attached only to disabled target overrides are not required or emitted.

The Node compiler validates the real filesystem. The browser compiler performs
the equivalent check against its virtual filesystem. For entries outside
`.promptscript/` at a custom depth, pass the explicit `projectRoot` compiler
option.

Existing command arrays remain supported:

```promptscript
command: ["python3", ".promptscript/scripts/validate.py", "--strict"]
cwd: "project"
```

To migrate a target-specific command, remove project-root variables and shell
wrappers from source:

```text
# Before: target-specific and rejected by current interpolation checks
command: ["python3", "${FACTORY_PROJECT_DIR}/.promptscript/scripts/validate.py", "--strict"]
```

```promptscript
# After: one portable resource for every native target
script: {
  path: ".promptscript/scripts/validate.py"
  interpreter: "python3"
  args: ["--strict"]
}
cwd: "project"
```

`cwd: "project"` makes the project-root requirement explicit. A value such as
`cwd: "tools/hooks"` resolves from project root. The location of the generated
hook configuration does not determine command working directory.

Shell interpolation is rejected in source. Target adapters preserve source
argument boundaries when a platform requires one command string. Factory
shell-quotes command arguments, while GitHub emits separate `bash` and
`powershell` commands. Commit shared hook programs under
`.promptscript/scripts/`, rather than duplicating them under target
directories, and review inherited hooks as executable policy. Prefer `script`
for repository-local programs because target adapters can resolve the script
path independently from the agent session directory.

### Project-Root Strategy by Target

| Target         | Root source                     | PromptScript `script` behavior                                           |
| -------------- | ------------------------------- | ------------------------------------------------------------------------ |
| Claude Code    | `CLAUDE_PROJECT_DIR`            | Requires a non-empty root before invoking the script                     |
| Factory Droid  | `FACTORY_PROJECT_DIR`           | Requires a non-empty root before invoking the script                     |
| GitHub Copilot | Native `cwd`                    | Emits `cwd` plus separate Bash and PowerShell commands                   |
| Cursor         | `git rev-parse --show-toplevel` | Requires a non-empty Git worktree root on Unix                           |
| Codex          | `git rev-parse --show-toplevel` | Requires a non-empty Git root in Unix and Windows output                 |
| Gemini CLI     | `GEMINI_PROJECT_DIR`            | Requires a non-empty root before invoking the script                     |
| Windsurf       | Native `working_directory`      | Emits Unix and Windows commands relative to that cwd                     |
| Grok Build     | `GROK_WORKSPACE_ROOT`           | Requires a non-empty root before invoking the script                     |
| OpenCode       | Plugin context                  | Generated plugin resolves the worktree or working dir and spawns from it |

Cursor and Codex require the project to be a Git worktree because their native
hook contracts do not expose a stable project-root variable.

Payload `cwd` describes where an event occurred. It does not configure the
working directory of the hook command. `GITHUB_WORKSPACE` belongs to GitHub
Actions and is not a portable GitHub Copilot hook variable.

### Shell and Failure Behavior

The `cd` wrapper emitted for Claude Code and Factory Droid targets a POSIX
shell. Claude Code and Factory Droid hook payloads assume a POSIX environment.
For Windows coverage, prefer the GitHub Copilot target: its native `cwd` field
and separate `bash` and `powershell` payloads are cross-shell.

Environment-root wrappers check their required variable before `cd`, the
interpreter, or a project-relative command can run. An unset or empty variable
writes a target-specific error to stderr and exits non-zero:

```sh
if [ -z "${FACTORY_PROJECT_DIR:-}" ]; then
  printf '%s\n' \
    'PromptScript factory hook requires non-empty FACTORY_PROJECT_DIR.' >&2
  exit 1
fi
```

Cursor and Codex wrappers similarly reject a failed, empty, or whitespace-only
`git rev-parse --show-toplevel` result. Codex Windows output checks
`$LASTEXITCODE` and `[string]::IsNullOrWhiteSpace` before `Set-Location` or the
interpreter:

```powershell
$promptscriptProjectRoot = git rev-parse --show-toplevel 2>$null
if (
  $LASTEXITCODE -ne 0 -or
  [string]::IsNullOrWhiteSpace($promptscriptProjectRoot)
) {
  [Console]::Error.WriteLine(
    'PromptScript codex hook requires a Git worktree project root.'
  )
  exit 1
}
```

The guard exit code depends on the event. For `pre-tool-use` and
`pre-terminal-command` it is `2`: Claude Code, Factory Droid, Cursor, Codex,
Gemini CLI, and Grok Build block the tool call on exit 2 and let it run on any
other code, so a gate hook fails closed when the root is missing.

For `post-tool-use` it is `2` on Claude Code and Factory Droid only. The tool
already ran, so exit 2 blocks nothing there, it only sends stderr back to the
model. With exit `1` the message only lands in the logs and the agent does not
know the check was skipped. Codex, Cursor, Gemini CLI, and Grok Build keep `1`
for `post-tool-use`.

All other events exit `1` as shown above. On `stop` exit 2 would keep the agent
running instead of stopping, and on `user-prompt-submit` it would block the
user prompt, so both stay `1`.

The same guards apply to a `command` array when it declares `cwd`. A command
without `cwd` remains target-native and does not perform an unnecessary root
lookup. No root strategy falls back to `$PWD`, `pwd`, or the process working
directory.

GitHub Copilot and Windsurf retain their native cwd fields. VS Code retains its
workspace cwd field. PromptScript reports `PS4002` because it cannot
independently verify that the host supplied the requested repository cwd. A
host that cannot supply that cwd must reject or skip the hook, not execute it
from another directory.

On Windows, GitHub, Codex, and Windsurf emit PowerShell-safe commands. The
`python3` interpreter maps to `py -3`. Unix-only shell interpreters (`bash`,
`sh`, and `zsh`) cause an actionable compatibility warning instead of a
silently incomplete Windows command.

### Hook Capability Matrix

All 50 coding agent targets have an explicit lifecycle-hook classification. The two prompt
targets write no hooks. `All`
means all nine portable events; `watch` means `prs compile --watch`.

| Target         | Status       | Config path                         | Portable events                                                 | Command format                 | Timeout       | Project root               | Fallback                  |
| -------------- | ------------ | ----------------------------------- | --------------------------------------------------------------- | ------------------------------ | ------------- | -------------------------- | ------------------------- |
| `github`       | Native       | `.github/hooks/promptscript.json`   | All except terminal                                             | JSON with Bash and PowerShell  | seconds       | Native `cwd`               | Use `multifile` or `full` |
| `claude`       | Native       | `.claude/settings.json`             | All                                                             | Nested command hooks           | seconds       | Environment                | Use `full`                |
| `cursor`       | Native       | `.cursor/hooks.json`                | Terminal/tool, session/setup, prompt submit, subagent, stop     | Versioned JSON commands        | seconds       | Git root                   | Use `full`                |
| `antigravity`  | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `factory`      | Native       | `.factory/hooks.json`               | Terminal/tool, session/setup, prompt submit, notification, stop | Nested command hooks           | seconds       | Environment                | Use `multifile` or `full` |
| `opencode`     | Native       | `.opencode/plugins/promptscript.ts` | Pre and post tool use                                           | Generated TypeScript plugin    | milliseconds  | Plugin context             | Use `multifile` or `full` |
| `gemini`       | Native       | `.gemini/settings.json`             | Terminal/tool, session/setup, prompt submit, stop               | Nested command hooks           | milliseconds  | Environment                | Use `multifile` or `full` |
| `windsurf`     | Native       | `.windsurf/hooks.json`              | Terminal/tool, stop                                             | Unix and PowerShell entries    | -             | Native `working_directory` | Use `multifile` or `full` |
| `cline`        | Plugin-only  | -                                   | -                                                               | SDK plugin                     | -             | -                          | Plugin or watch           |
| `roo`          | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `codex`        | Native       | `.codex/hooks.json`                 | Terminal/tool, session/setup, prompt submit, subagent, stop     | JSON Unix and Windows commands | seconds       | Git root                   | Use `multifile` or `full` |
| `continue`     | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `augment`      | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `goose`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `kilo`         | Plugin-only  | -                                   | -                                                               | CLI plugin                     | -             | -                          | Plugin or watch           |
| `amp`          | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `trae`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `junie`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `kiro`         | Agent-scoped | `.kiro/agents/*.json`               | Custom-agent events                                             | Agent hook object              | target-native | Agent workspace            | Custom agent or watch     |
| `cortex`       | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `crush`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `command-code` | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `kode`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `mcpjam`       | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `mistral-vibe` | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `mux`          | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `openhands`    | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `pi`           | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `qoder`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `qwen-code`    | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `zencoder`     | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `neovate`      | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `pochi`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `adal`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `iflow`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `openclaw`     | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `codebuddy`    | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `gitlab-duo`   | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `aider`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `amazon-q`     | Agent-scoped | Custom agent file                   | Custom-agent events                                             | Agent hook object              | target-native | Agent workspace            | Custom agent or watch     |
| `warp`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `zed`          | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `jules`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `devin`        | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `grok`         | Native       | `.grok/hooks/promptscript.json`     | All except terminal                                             | Nested command hooks           | seconds       | Environment                | Use `full`                |
| `kimi`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `mimo`         | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `deep-agents`  | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `forgecode`    | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |
| `hermes`       | Unsupported  | -                                   | -                                                               | -                              | -             | -                          | watch                     |

Plugin-only and custom-agent APIs are not emitted as universal project hooks
because they require runtime plugin code or selecting a non-default agent.
Every non-native target and every unsupported output mode reports `PS4002` with
the target-specific fallback. PromptScript never silently omits an enabled
`@hooks` block.

### User prompt hooks

`user-prompt-submit` runs each time the user sends a message. A common use is to
repeat the current goal so that the agent does not lose it in a long session:

```promptscript
@hooks {
  remind: {
    event: "user-prompt-submit"
    script: {
      path: ".promptscript/scripts/remind.mjs"
      interpreter: "node"
    }
  }
}
```

What happens with the hook output differs between hosts:

| Target         | Native event          | Output reaches the model   |
| -------------- | --------------------- | -------------------------- |
| Claude Code    | `UserPromptSubmit`    | Yes, plain stdout          |
| Factory Droid  | `UserPromptSubmit`    | Yes, plain stdout          |
| Codex          | `UserPromptSubmit`    | Yes, plain stdout          |
| Gemini CLI     | `BeforeAgent`         | Only as JSON (`PS4002`)    |
| GitHub Copilot | `userPromptSubmitted` | No (`PS4002`)              |
| Cursor         | `beforeSubmitPrompt`  | No (`PS4002`)              |
| VS Code Agent  | `UserPromptSubmit`    | No (`PS4002`)              |
| Grok Build     | `UserPromptSubmit`    | Not documented (`PS4002`)  |
| Windsurf       | -                     | Hook is omitted (`PS4002`) |
| OpenCode       | -                     | Hook is omitted (`PS4002`) |

Where the output does not reach the model, PromptScript still emits the hook, so
you can use it for logging or other side effects. A hook command that itself
exits 2 blocks the prompt. Gemini CLI reads only one JSON object from stdout, and
plain text is not passed to the model:

```json
{
  "hookSpecificOutput": {
    "additionalContext": "Current goal: finish the release notes."
  }
}
```

A target override can replace the script for Gemini CLI. Matchers have no effect
on this event, and PromptScript reports `PS4002` when one is set. Cursor compares
the matcher with the event name, so the Cursor output always uses `.*`. The Grok
output has no matcher.

### Terminal command semantics

Use `pre-terminal-command` when the hook intends to observe terminal commands.
PromptScript selects a deterministic native matcher or event and reports
`PS4002` whenever the host contract is best effort or unsupported:

| Host                     | Terminal coverage               | Native tool or event                                 |
| ------------------------ | ------------------------------- | ---------------------------------------------------- |
| Claude Code              | Guaranteed                      | `Bash`                                               |
| Factory Droid            | Guaranteed                      | `Execute`                                            |
| Codex                    | Guaranteed                      | `Bash`                                               |
| Windsurf                 | Guaranteed                      | `pre_run_command`                                    |
| Cursor                   | Best effort (`PS4002`)          | `Shell` or `run_terminal_cmd`                        |
| Gemini CLI               | Best effort (`PS4002`)          | `run_shell_command`                                  |
| VS Code Agent            | Best effort (`PS4002`)          | `run_in_terminal`, filtered inside the command       |
| GitHub Copilot CLI/cloud | Unsupported (`PS4002`, omitted) | Tool coverage differs                                |
| Grok Build               | Unsupported (`PS4002`, omitted) | No audited terminal contract                         |
| OpenCode                 | Unsupported (`PS4002`, omitted) | Plugin hooks cover tool calls, not terminal commands |

Claude, Factory, Codex, Cursor, Gemini, and VS Code map the event to their
pre-tool event with the matcher shown above. Windsurf emits only
`pre_run_command`, not all pre-tool events. A target override can set `matcher`
to a different native tool name. VS Code retains `run_in_terminal` for
readability, but the host currently ignores matcher values, so the command
must inspect `tool_name` and `tool_input`.

If a host does not guarantee the desired terminal path, use `prs compile
--watch` for regeneration or filter the hook payload inside a script. A
`pre-tool-use` hook with a broad matcher does not claim universal terminal
coverage.

Contract references:

- [Claude Code hooks](https://code.claude.com/docs/en/hooks)
- [Factory Droid hooks](https://docs.factory.ai/reference/hooks-reference)
- [GitHub Copilot hooks](https://docs.github.com/en/copilot/reference/hooks-reference)
- [Cursor hooks](https://cursor.com/docs/hooks)
- [Codex hooks](https://developers.openai.com/codex/hooks)
- [Gemini CLI hooks](https://geminicli.com/docs/hooks/reference/)
- [Windsurf hooks](https://docs.windsurf.com/windsurf/cascade/hooks)
- [Grok Build hooks](https://docs.x.ai/build/features/hooks)
- [OpenCode plugins](https://opencode.ai/docs/plugins/)
- [VS Code Copilot Agent Hooks](https://code.visualstudio.com/docs/copilot/customization/hooks)

For example, the portable hook above generates this Factory command:

```json
{
  "type": "command",
  "command": "if [ -z \"${FACTORY_PROJECT_DIR:-}\" ]; then printf '%s\\n' 'PromptScript factory hook requires non-empty FACTORY_PROJECT_DIR.' >&2; exit 2; fi; cd \"$FACTORY_PROJECT_DIR\" && python3 \"$FACTORY_PROJECT_DIR\"/.promptscript/scripts/validate.py --strict # promptscript-generated:validate-types"
}
```

The GitHub repository hook uses its native working-directory field:

```json
{
  "type": "command",
  "bash": "python3 .promptscript/scripts/validate.py --strict # promptscript-generated:validate-types",
  "powershell": "& 'py' '-3' '.promptscript/scripts/validate.py' '--strict' # promptscript-generated:validate-types",
  "cwd": "."
}
```

## Workflows

Workflows describe repeatable multi-step procedures:

```promptscript
@workflows {
  release: {
    description: "Prepare a validated release"
    content: """
      1. Review changes since the previous release
      2. Run formatting, linting, type checks, and tests
      3. Validate generated PromptScript output
      4. Prepare release notes
      5. Request approval before publishing
    """
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH35zZmoAazAoC2VAq15qGFgMOBgwuuDgqThGagg0LAg2FJAABUbMRrFeADcMKAhxbGkGppgWmDzOnTYOdhHYkDjt9N4AJRgZiBhzHRwMVnUDOAhWRjtbe0ar92VG5tax06ACYKOcPCoyiRsINHnReAt2K91PCsI40HZGDgYIxynB4Q8ZBw4KYgcEAMxggBq80Wy14T1YMDUHBk42YZCwAGVev0sIY3Fg0IKybwACxg8YwSZ2f7rVq8VjMYmigCsYIuAEc3PB+Rg0DRmHMoLwAEYwMBlOzC00LOA4ZFAw5bXiFAogfIAXQYnCw1Ec+CIpHIMCotBADBmzJebHwqQ9QA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Targets with native workflow discovery receive dedicated files, such as
`.claude/workflows/<name>.md`. Other targets retain workflow guidance through their instruction
output when supported by the formatter.

Use workflows for procedures that agents should follow. Use lifecycle hooks for commands that must
run at a specific event.

## Source Compilation Hooks

`prs hooks install` configures supported AI tools to compile `.prs` source automatically:

```bash
prs hooks install
prs hooks install claude
```

Installed hooks:

- Recompile after supported AI tool edits to PromptScript source.
- Prevent direct edits to generated instruction files.
- Redirect agents to the source `.prs` file.

This CLI feature is separate from the language-level `@hooks` block.
For Copilot, `.github/hooks/promptscript-vscode.json` configures VS Code Agent
Hooks; it is not the GitHub repository hook file generated from `@hooks`.
Factory CLI installation uses `.factory/hooks.json` and migrates unambiguous
legacy entries from `.factory/settings.json`. Factory compilation performs the
same migration when the canonical file is absent. Use `prs compile --dry-run`
to preview the change or `--no-migrate-factory-hooks` to retain warning-only
behavior.

## Commands and Workflows

Use `@shortcuts` for user-invoked actions:

```promptscript
@shortcuts {
  "/release": {
    prompt: true
    description: "Run release workflow"
    content: "Follow the release workflow and stop before publishing."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH344HGZqLEY3U15Aq3CQAHpqGFgMOBgIsLrg4JpmMiwwrGo3TvrgqThGagg0LAg2FJAAJQ9eFraO3nNygGswKAs83p02DnZlgDFmKCPzBRw7TZh2u13qA-uxT1ksZjQvAARjAwOU7Gg3ECoEocBBWOoKCdeIUCiB8gBdBicEaOfBEUjkGBUWggBgANxgtEWrHwqXRQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

Recommended model:

- `@shortcuts` defines entry points.
- `@agents` defines responsible specialists.
- `@skills` defines reusable capabilities.
- `@workflows` defines procedures.
- `@hooks` enforces lifecycle checks.

## Multi-Build Automation

Named builds generate scoped output for multiple packages or applications:

```yaml
builds:
  api:
    entry: .promptscript/api.prs
    output: packages/api
    targets:
      - factory
      - codex
  web:
    entry: .promptscript/web.prs
    output: packages/web
    targets:
      - cursor:
          version: full
```

```bash
prs compile --build api
prs compile --all-builds
```

Build profiles support nested `AGENTS.md` and platform-specific output inside monorepos.

## Related Documentation

- [AI Tool Hooks](../guides/hooks.md)
- [CLI Reference](../reference/cli.md)
- [Configuration: Build Profiles](../reference/config.md#builds)
- [Language Reference: `@hooks`](../reference/language.md#hooks)
- [Language Reference: `@workflows`](../reference/language.md#workflows)
- [MCP Servers and Plugins](integrations.md)
