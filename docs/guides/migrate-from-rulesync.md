---
title: Migrate from rulesync
description: Turn a .rulesync folder with its rules, commands, subagents, skills, MCP servers, hooks and permissions into a PromptScript project with prs migrate.
---

# Migrate from rulesync

`prs migrate` reads a [rulesync](https://github.com/dyoshikawa/rulesync) project from its
`.rulesync/` folder and `rulesync.jsonc`. It never changes or deletes a file of rulesync.

```bash
# See what would be written
prs migrate --static --dry-run

prs migrate --static

# First import your own text from the files which rulesync wrote, see below
# Look at the warnings too, and move the hook scripts out of .rulesync/
prs validate --strict

# Then replace the files of rulesync
prs compile --force
```

`prs migrate --static` ends with these steps as a numbered list, and leaves out those which your project does
not need. With `--dry-run`, `--files` or `--llm` the list of these steps is not there.

Look for [own text in the files which rulesync wrote](#files-which-rulesync-wrote) before you use
`--force`, because it replaces them. Commit your work too, so that `git diff` shows what is different.
Git has no copy of a file which it ignores or does not track, and the block of rulesync in `.gitignore`
can hide these files. Copy them to a folder outside of the project first.

## What Is Taken

| rulesync                                      | PromptScript                                                     |
| --------------------------------------------- | ---------------------------------------------------------------- |
| Rules with `root: true`, or for every file    | Text of the project, the root rules first                        |
| Rules with other `globs`                      | An entry in [`@guards`](../reference/language.md#guards)         |
| `agentsmd.subprojectPath` of a rule           | A `@guards` entry for that folder, when the rule has no `globs`  |
| `.rulesync/commands/**/*.md`                  | `.promptscript/commands/<name>.md`, `git/commit` is `git-commit` |
| `.rulesync/subagents/**/*.md`                 | `.promptscript/agents/<name>.md`                                 |
| `.rulesync/skills/`, also `.curated`          | `.promptscript/skills/<name>/` with its files                    |
| `mcpServers` in `.rulesync/mcp.jsonc`         | [`@mcpServers`](../reference/language.md#mcpservers)             |
| `hooks` in `.rulesync/hooks.jsonc`            | [`@hooks`](../reference/language.md#hooks) and a script for each |
| `permission` in `.rulesync/permissions.jsonc` | `settings.permissions` of the `claude` target                    |
| `targets` in `rulesync.jsonc`                 | `targets` in `promptscript.yaml`                                 |

The older `.json` files are read when there is no `.jsonc` file. When the project also has a
`.ruler/` folder, only that one is read.

### Only What Is Turned On

`features` in `rulesync.jsonc`, or the features of each tool in `targets`, decide what is taken.
Without them rulesync writes only the rules, and so does the migration. If you turn features on with
the `--features` option of rulesync, write them into `rulesync.jsonc` before you migrate.

A feature which is off for some of the targets of your project stays off for them. A target for which
rulesync writes nothing, because `rulesync.jsonc` does not name it, has every feature off. The targets of your
project are those of `promptscript.yaml` when there is one, else those of `--targets` or `rulesync.jsonc`:

| Feature                           | For the tools which do not have it                                                                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `rules`                           | Each rule becomes an entry in `@guards` with `onlyFor`, see below. A target which `rulesync.jsonc` does not name gets the rules, and a warning names it                                        |
| `skills`, `subagents`, `commands` | `only-for` in the header of each file                                                                                                                                                          |
| `mcp`                             | `onlyFor` in each server. When a section of a tool which is no target of the project turns a server off, or no target would get it, the server has `enabled: false`. Remove the line to use it |
| `hooks`                           | `enabled: false` for the target in each hook. The same when `hooksDisabled` or `disableAllHooks` turns off all hooks of a tool, or when the tool has its own hooks for the event               |
| `permissions`                     | Only `claudecode` counts, because only Claude Code gets them                                                                                                                                   |

### Files for Some Targets Only

What rulesync does not give to a target of your project is not given to it by the migration. This counts
for features, for `targets` in the header of a file, for `enabled: false` or `disabled: true` in the
section of a tool, and for `include` and `includeRoot` of the rules. The file stays for the other
targets, with a list of them in [`onlyFor`](../reference/language.md#entries-for-some-targets):

```promptscript
@meta {
  id: "my-project"
  syntax: "1.8.0"
}

@guards {
  "overview": {
    applyTo: ["**/*"]
    onlyFor: ["claude"]
    description: "Overview"
    content: "Use strict mode."
  }
}
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gAIkxYYABMAA6rQYIgATRIJEgSATwC0NZgCsYjLPLES4i9hkKz5ARgoAOCgAZdrAL5ix3AOYBXDNSlxheuSDMAG4w1EEQMADu8rKi4hKCGGjkigAqzLLI8gBU2QD02fIAuv4SbFCKAGLM1JnyjFAY7lIwxaWCLXCM1BBoWBBspiAA8iFhEdEg7SzsnFhDAKpwMIJwWD3agiTMLRT2Ek6OIA5FDHPUivhEpOQwVLQgDGNwA6z4ZsdAA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

In a skill, subagent or command the list is `only-for: [claude]` in the header. A file which all
targets have gets no list. A target which you add later is in none of the lists, so add it where you want it.

| File     | What to know                                                                                                                                                                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rule     | Other text goes to every target, so a rule for the whole project becomes an entry for `**/*`. Claude Code then loads it when it reads a file, not at the start. A manual rule such as `trigger: manual` and one with a `channel` are off for that tool too |
| Skill    | Codex reads `disable-model-invocation` from another file, which PromptScript does not write, so Codex is not in the list of such a skill                                                                                                                   |
| Subagent | A target where PromptScript cannot write a limit of the subagent is not in the list                                                                                                                                                                        |
| Command  | A command has no place for `disable-model-invocation: true`, so a target with it is not in the list                                                                                                                                                        |

Some files cannot have a list which is right. They are left out, and a warning names them:

- A rule when none of its targets writes `@guards`, for example only Codex or OpenCode. When only some
  of them do not write it, the rule is taken and a warning names these targets.
- A file which would get into a folder which another tool reads too. Cursor has its skills in
  `.agents/skills`, where Codex, Amp and OpenClaw read them. When one
  of these must not have a skill and none of them has it, Cursor does not get it either. The same for
  Grok Build and the files of Claude Code.

To have such a rule in every target, write its text into a block without globs in your entry file, for
example `@context`. It is then a rule for the whole project, also for the other files. `prs import <file>`
does this only for a rule without globs. One with globs becomes a `@guards` entry, and Codex and
OpenCode do not write it.

The lists need syntax `1.8.0` in the entry file, and the migration sets it. When it cannot raise the
version of your own entry file, it writes nothing and says why.

A tool is also not in the list when its section makes the file narrower: with globs of its own, with
a limit such as `disallowed-tools`, or with `disable-model-invocation: true`. PromptScript does not
write the section, so this tool would get more than before. A skill, command or subagent with such a
field at the top of its header is left out for all tools, and a warning names the field. Only the
`paths` of a skill stay, because PromptScript copies them.

### Fields of Subagents and Skills

Only the shared fields of a file are taken. A subagent also keeps `model`, `tools` and
`disallowedTools` of each tool under `targets.<name>`. Of a list of models only the first one is taken.
A field in a form which PromptScript cannot read, such as a table in `compatibility`, is left out. A
warning names each field which has no place. Look for these, and add them again by hand:

| File         | What is lost                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Rule         | All fields in the section of a tool, such as `claudecode.paths` or `cursor.alwaysApply`                                          |
| Command      | `allowed-tools`, and all fields in a section, such as `claudecode.model`, `claudecode.argument-hint`, `claudecode.allowed-tools` |
| Skill        | The same as for a command                                                                                                        |
| Subagent     | Other fields in a section, such as `permissionMode`, `skills`, `maxTurns` or `reasoningEffort`                                   |
| `.curated/*` | All sections. rulesync does not use them there                                                                                   |

A skill keeps a shared `disable-model-invocation: true` and `user-invocable: false`.

A rule, command, subagent or skill with a header which is not understood is left out as a whole, and a
warning names it, because a limit can be in it. This is a header which is no valid YAML, has no end or
is over 64 KB, and also one with an unknown value for a limit, for example `targets: claudecode` in place
of a list or `enabled: "false"` in place of a switch. The warnings never have the text of the file. The
`description` of a rule for the whole project has no place and is named too.

### In a Project with a Config

Rules, servers and hooks always go to `.promptscript/migrated/`, and the entry file
`.promptscript/project.prs` gets an `@use` for them. In a project which already has a
`promptscript.yaml` the config stays as it is, and a warning names the targets which only rulesync had. A
server or hook with a name which your project already has is left out, and the entry file is raised to
the syntax version which the new blocks need. The permissions are not written then. A warning has the lines for `promptscript.yaml`, and until you add
them nothing enforces the `deny` rules.

When your project has a block in a shape which takes no other text, for example `@context` with fields
only, the text for it goes to another block, and a warning names both. An imported rule for some files
with the name of an own `@guards` entry gets a new name. After the migration the command reads the
project again, and a warning names each line of the rules which is not in it. With `--dry-run` there is
no such check, and also not when the project does not resolve.

`--files` imports only the rule files you name, also with the targets which they have in rulesync.
`--llm` covers the rule files only, and not those which only some targets have. A warning names them.
With both flags the targets of the project are those of `rulesync.jsonc` only when it has neither a config
nor a file of a known tool.

## What Changes

When a settings file of rulesync, such as `rulesync.jsonc` or `mcp.json`, cannot be read, the command
stops and writes nothing. The same when it is a symbolic link. With `--files` and `--llm` it reads only `rulesync.jsonc`. Everything
that is left out is printed as a warning. These are the common ones:

- **Comments in a header.** The headers of commands, subagents and skills are written new, so YAML
  comments in them are not kept. The header of a rule is not copied at all.
- **Personal rules.** Rules with `localRoot: true` are left out, because Git ignores them and
  `.promptscript/` belongs in Git. The warning names the files. Keep their text in a file which Git
  ignores, such as `CLAUDE.local.md`.
- **Permissions.** Only Claude Code gets them. The other targets have no allow, ask or deny rules
  after the migration, so set them in the tool itself. When `claudecode.permission` and the shared
  rules differ, the stricter one is taken: `deny` before `ask` before `allow`. When a `deny` or `ask`
  rule cannot be written, the `allow` rules which Claude Code checks together with it are left out too:
  those for `edit`, `write` and `notebookedit`, those for `read`, `glob` and `grep`, or those for all MCP
  tools. The warning says which ones and why. A rule with a variable
  such as `${HOME}` is left out, because `promptscript.yaml` would put the value of the variable there. A warning names what Claude Code may do without
  asking, so look over it in a project which is not yours.
- **Hooks.** `@hooks` takes no shell syntax, so each command becomes a script in
  `.promptscript/scripts/`. These events are taken: `sessionStart`, `preToolUse`, `postToolUse`,
  `beforeSubmitPrompt`, `subagentStart`, `notification` and `stop`. Hooks with a prompt are not, and
  also not the events of one tool with other input, such as `beforeShellExecution`.
- **Arguments of hooks.** `args` stand after the command in the script, each one in quotes. A hook is
  left out when its command is more than one word or an argument has a `$`.
- **Hooks with a field which changes what they do.** With `if`, `when`, `commandRegex`, `sessionTypes`,
  `once`, `env`, `shell`, `source`, `failClosed` or `blockOnError` a hook is left out, because it would
  run at another time or in another way. Other fields, such as `name`, are only named.
- **Hooks which can block, for OpenCode.** With rulesync a `preToolUse` hook can
  stop a tool call in OpenCode. The plugin which PromptScript writes does not wait for a hook, so
  these are left out there and a warning names them. Use the `permission` setting of OpenCode for
  what must be blocked.
- **Names which differ only in case.** Of two skills, such as `Review` and `review`, one is taken and a
  warning names the other. On many disks they are the same folder.
- **Large files.** The command stops at a Markdown or settings file of rulesync over 1 MB and names
  it. Another file of a skill over 100 MB is left out.
- **Curated files.** Your own rule, command, subagent or skill replaces one with the same name in
  `.curated/`, as in rulesync, and a warning names it.
- **Matchers of hooks.** A list such as `Write, Edit` becomes `Write|Edit`, and `Bash, mcp__docs__.*`
  becomes `^(?:Bash|mcp__docs__.*)$`. A hook with another list, which no name could match, is left out. OpenCode and Factory have
  other names of tools, so they get their own matcher under `targets`. A warning has the names which
  OpenCode does not know.
- **Timeouts of hooks.** `@hooks` takes 100 ms to 10 minutes, and another value is changed to the
  nearest one. A hook without a timeout keeps the default of the tool: 10 minutes for Claude Code (30
  seconds for `beforeSubmitPrompt`) and for OpenCode. Cursor does not document its default. There
  the hook gets 10 seconds, and a warning names it.
- **Limits of a subagent.** A subagent with a tool limit is left out for targets which cannot write it,
  for example Cursor and Codex. PromptScript cannot write some of them, for example `tools` and
  `permission` of OpenCode, `sandbox_mode` of Codex or `readonly` of Cursor. The subagent would be able
  to do more there than before, so that target is not in its `only-for`.
- **Cursor.** It gets `version: full` when there are skills, subagents, servers or hooks, because the
  other versions do not write them.
- **MCP servers with an unknown value.** A server is left out when `targets`, `enabled`, `disabled`,
  `enabledTools` or `disabledTools` has a value which is not understood. `env` of a server with a `url` and
  `headers` of one with a command have no place and are named.
- **MCP servers for a target without them.** PromptScript writes no MCP file for some targets, for
  example OpenCode. A warning names them.
- **Sections for one tool**, such as `codexcli` in the MCP, hooks and permissions files. Only what
  such a section turns off, and the permissions of `claudecode`, count. A tool with other settings for a
  shared MCP server does not get this server. Other parts of these files are named.
- **Secrets of MCP servers.** A literal secret which is a whole value of `env` or `headers`, also after
  `Bearer`, is replaced by a new variable with the names of the server and the key, for example
  `${DOCS_API_KEY}`. The warning says which variable to set. A server which has, or can have, a literal
  secret in its command, its arguments or its `url` is left out as a whole, and the warning names its
  file. Read the secret from a variable there and run the command again, or write the server into
  `@mcpServers` yourself.
- **Hooks and permissions which can have a literal secret or a webhook address.** They are not taken. For
  a hook the warning has the file and line. Read the value from a variable first, or write the hook into
  `@hooks` yourself. `$(command)` is no literal secret. A short `-p` counts only for programs which
  take a password there, such as `mysql` or `docker login`. In the command of an MCP server it also counts
  for a program which the command does not know.
- **How a secret is found.** For a name such as `--token`, `password=` or `licenseKey` every literal value
  counts, also `true` or a number. Without such a name the command looks for the usual forms of keys and
  for long random words. A new variable never has a name which a file of your project already reads. No
  such check is complete, so look over the new files before you commit them, above all `@mcpServers`,
  the scripts and `promptscript.yaml`.
- **Files of a skill.** `.git` folders are not copied, and no files which usually hold a secret: `.env`,
  `.envrc`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json` and key files such as
  `id_rsa` or `*.pem`. A secret in another file is copied with it. Binary files and files over 1 MB are
  copied, but `prs compile` does not write them, and the warning names them.
- **Symbolic links.** They are not followed, also not `.rulesync`, `.gitignore` or the `.skillignore` of a skill.
- **Other files in `.rulesync/`.** Checks, models, workflows, ignore files and files with another ending
  are not read. One warning at the end names all of them.
- **`agentsmd` and `agentsskills`.** They are for every tool which reads `AGENTS.md` or `.agents/skills`, so
  they are no targets. A warning says when none of your targets writes the same, then add one which
  does, for example `codex`.
- **`sources` and `outputRoots`.** They were not taken. Skills which rulesync has installed from `sources` are copied as they are now.
- **Rules without a heading.** The longest one can move before the others.

## Cline

rulesync writes the rules for Cline into the folder `.clinerules/`, and PromptScript writes one file with
the name `.clinerules`. So `prs compile` stops as long as the folder is there, and the migration warns.
Before you compile, set another output, and delete the files of rulesync in the folder:

```yaml
targets:
  - cline:
      output: .clinerules/promptscript.md
```

## A Second Run

The command writes a file which does not exist yet, and leaves one alone which already has the same text.
For every other file which it would change, it stops before it writes anything and names all of them. Use
`--force` to replace them, or `--backup` to keep a copy. Only an `@use` line and a newer syntax version
are added to your entry file without a question. The command deletes no file, and a file which it
replaces keeps its own `@use` lines. A warning names an `@use` inside a block which is not in the new text.

A last warning names the files in `.promptscript/migrated/` which this run did not write, for example
because their rule is gone. They stay as they are. Delete them and their `@use` line when you do not
need them. With `--files` there is no such warning.

When there is nothing new, for example after you have deleted `.rulesync/`, the command says so and names
the files of the earlier migration. Keep those which your project uses, because they have your rules now.

When a rule file is gone, or with `--files`, a kept `@use` line can move to the end of its file, so the
next run can ask for `--force` once although no text has changed.

## Skills Which Are Already in .agents/skills

PromptScript also reads the skills in `.agents/skills`, for example those which `npx skills` has
installed. This has nothing to do with rulesync:

- `prs compile` stops with `PS2000` when the frontmatter of such a skill is not valid YAML. A list in
  `metadata` only gives a warning.
- When `.claude/skills/<name>` is a link to `.agents/skills/<name>`, the link stays, see
  [Skills Installed by Another Tool](local-skills.md#skills-installed-by-another-tool). Another link in
  an output path stops the compile with `PS1003`.

When the other tool should go on managing these skills, add `universalDir: false` to
`promptscript.yaml`. PromptScript then does not read them. It still writes to this folder for targets
such as Codex, so a skill of yours with the same name can replace the installed one with
`prs compile --force`. Rename one of the two before you compile, or leave the skill out of the target
with [`includeSkills`](../reference/config.md#targets), a list of the skills which it gets.

## Files Which rulesync Wrote

rulesync puts no mark into its instruction files, so the path decides. In a project with rules in
`.rulesync/rules/`, a file which rulesync writes for your `targets`, such as `CLAUDE.md`, `AGENTS.md` or
those in `.cursor/rules/`, is not imported, and a warning names each one. The command does not check if
there is other text in it.

When you have added own text to such a file, run `prs import` for it after the migration. Import it
before you compile, because `prs compile --force` replaces the file:

```bash
prs import CLAUDE.md --output .promptscript/claude-md
```

Then add `@use ./claude-md/imported` to `.promptscript/project.prs`. When `promptscript.yaml` has another entry
file, in `input.entry` or in the `entry` of a build, add it there, with a path relative to that file. For
an entry file in the project root it is `@use ./.promptscript/claude-md/imported`. With more than one entry file add
it to each one which needs the text.

For a second file use another folder, and add a second line:

```bash
prs import AGENTS.md --output .promptscript/agents-md
```

```promptscript
@use ./claude-md/imported
@use ./agents-md/imported
```

<!-- playground-link-start -->
<a href="https://getpromptscript.dev/playground/?s=N4IgZglgNgpgziAXAbVABwIYBcAWSQwAeGAtmrAHRoBOCANCAMYD2AdljO-gMQAEAAiRhYMvDABNxMcbzjNeuCHF5hqGAOZD2vFmWjxebXhCzLmAd1bGruGL3IYAnuurMArq3EAdVoOGjgH15jcUReLwJiMlgIoNlHdgxCMIiARgoANgoABljWAF8fH343ODsKAHpGKAw3KQBaEnEKiDJmag5vX1Lyio1OU0bm1rR2zpB8unRsPEQmGrqYIZa2jukqWhAGFnYBnl4AZTc0cghpWXlbXiJScjtqD2UcGGoYCl4AOWYsewwOwzACmevHEzEYbi0IiwEDYdDEnl4rG+Yl4rwwUF+jAA1v0KMUhCJeIErCEUvNag0mitRmtvCA4nAEiJkuEQOksrl6SSSBBCBBWGEsA8YD5Cr44CJPH9xMpicEWFIwsgIgAFGqMGA4ZhQKTUWSS8TSiIAXTiHAl-PUStV6s12t1+owUuodNNBWKrwl1AgjGhbFlcXqrLVGA1Wp1L1R8CFPr9rDy+QmUxAmFw+H67DgyxGY3WNHoTDYHC4cz4RxOUDOMjkQLsN2i90evGer3eXx+mH+zEBV1B4Mh2BhrDhTpkSJ+ojRGMw2Nx+P8RLiEFCrIzgypOdpeWCjMSLLSmRy294PL5AoUwtFxQlo+lAZJCpg1pAIbD9sjN+drrN0ctz9fdoRnqn6Gi6JpXr4noxr6Q73sEQY2qGgEOlB3owWwCYTMaDADNQjj4PWdwbAWABuLxwEO+CpBMQA" target="_blank" rel="noopener noreferrer">
  <img src="https://img.shields.io/badge/Try_in-Playground-blue?style=flat-square" alt="Try in Playground" />
</a>
<!-- playground-link-end -->

The rules of rulesync in this file are there twice then, so remove them from the imported `.prs` file.
`prs migrate --files <file>` takes the file as it is too.

Two things come before `prs compile --force`:

- **Hook scripts in `.rulesync/`.** Move them with the files they use, and change their path in
  `.promptscript/scripts/`.
- **Installed skills** in `.agents/skills/` with the name of one of yours. `--force` replaces their
  `SKILL.md`. A warning of `prs migrate` names them, so rename one of the two when you need both.

Some files need a look after it:

- **Hooks run twice** until you remove those of rulesync. `prs compile` keeps hooks which it did not
  write in files such as `.claude/settings.json` and `.codex/hooks.json`. Also delete the plugin files
  with the name `rulesync-hooks`.
- **Texts which point into `.rulesync/`.** An agent or a skill can say "read `.rulesync/...`", and this
  does not work any more without the folder. A warning names the new files with such a text. Look at
  them first, and delete the folder after that.
- **Old rule files**, for example `.claude/rules/<rule>.md` or `.opencode/memories/<rule>.md`. The text
  of a rule for every file is now in the main file, such as `CLAUDE.md`, so it is there twice.
  `prs migrate` names these files at its end, and you delete them. It names only files with the same
  text as the rule. One with another text can be your own, so look at it before you delete it. When `instructions` in your
  `opencode.json` or `opencode.jsonc` has such a file, remove the line too.
- **Files which PromptScript does not write**, for example `.codex/rules/rulesync.rules`. They stay
  until you delete them.
- **`.gitignore`.** The block between `# Generated by Rulesync` and `# End of Rulesync` also hides
  files which PromptScript writes. Remove it, unless you want them ignored.
