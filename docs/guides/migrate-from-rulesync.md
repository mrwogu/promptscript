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
prs validate --strict

# Replace the files which rulesync wrote
prs compile --force
```

Commit your work before `--force`, so that `git diff` shows what is different.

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

| Feature       | For the tools which do not have it                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `skills`      | `includeSkills: false` in the target                                                                                                                                                                   |
| `subagents`   | `includeAgents: false` in the target                                                                                                                                                                   |
| `hooks`       | `enabled: false` for the target in each hook. The same when `hooksDisabled` or `disableAllHooks` turns off all hooks of a tool, or when the tool has its own hooks for the event                       |
| `mcp`         | Every server gets `enabled: false`, because PromptScript has one switch for all targets. A server which only its `targets` or the section of any tool turns off gets it too. Remove the line to use it |
| `commands`    | No command is taken when one of these tools would get them, because there is no switch                                                                                                                 |
| `permissions` | Only `claudecode` counts, because only Claude Code gets them                                                                                                                                           |
| `rules`       | They get the rules too, and a warning names the tools. Remove a target which must not have them                                                                                                        |

### Fields of Subagents and Skills

A subagent keeps the `model`, `tools`, `disallowedTools` and `reasoningEffort` of each tool under
`targets.<name>`. Of a list of models only the first one is taken. Commands and skills get the fields
of their `claudecode` section. A field in a form which PromptScript cannot read, such as a table in
`compatibility`, is left out.

`skills` in the `claudecode` section of a subagent is not taken when the project also has Codex, which
would get it too.

### In a Project with a Config

In a project which already has a `promptscript.yaml` the config stays as it is. Rules, servers and
hooks go to `.promptscript/migrated/`, and a warning names the targets which only rulesync had. A
server or hook with a name which your project already has is left out, and the entry file is raised to
the syntax version which the new blocks need. Skills and subagents which a target must not have are
left out until you turn them off for it in the config. The
permissions are not written then. A warning has the lines for `promptscript.yaml`, and until you add
them nothing enforces the `deny` rules.

When your project has a block in a shape which takes no other text, for example `@context` with fields
only, the text for it goes to another block, and a warning names both. An imported rule for some files
with the name of an own `@guards` entry gets a new name. After the migration the command reads the
project again, and a warning names each line of the rules which is not in it. With `--dry-run` there is
no such check, and also not when the project does not resolve.

`--files` imports only the rule files you name. `--llm` covers the rule files only.

## What Changes

Everything that is left out is printed as a warning. These are the common ones:

- **`targets` of a single file.** A rule, command, subagent or skill for some tools is now for every
  target. For skills and subagents use `includeSkills`, `excludeSkills`, `includeAgents` and
  `excludeAgents` of a [target](../reference/config.md).
- **Personal rules.** Rules with `localRoot: true` are left out, because Git ignores them and
  `.promptscript/` belongs in Git. The warning names the files. Keep their text in a file which Git
  ignores, such as `CLAUDE.local.md`.
- **Permissions.** Only Claude Code gets them. The other targets have no allow, ask or deny rules
  after the migration, so set them in the tool itself. When `claudecode.permission` and the shared
  rules differ, the stricter one is taken: `deny` before `ask` before `allow`. When a `deny` or `ask`
  rule cannot be written, the `allow` rules of the same tool are left out too. A warning names what Claude Code may do without
  asking, so look over it in a project which is not yours.
- **Hooks.** `@hooks` takes no shell syntax, so each command becomes a script in
  `.promptscript/scripts/`. These events are taken: `sessionStart`, `preToolUse`, `postToolUse`,
  `beforeSubmitPrompt`, `beforeShellExecution`, `subagentStart`, `notification` and `stop`. Hooks
  with a prompt are not. `beforeShellExecution` is only for Cursor, and not taken with a matcher.
- **Hooks which can block, for OpenCode.** With rulesync a `preToolUse` or `beforeShellExecution` hook
  can stop a tool call in OpenCode. The plugin which PromptScript writes does not wait for a hook, so
  these are left out there and a warning names them. Use the `permission` setting of OpenCode for
  what must be blocked.
- **Curated files.** Your own rule, command, subagent or skill replaces one with the same name in
  `.curated/`, as in rulesync, and a warning names it.
- **Matchers of hooks.** A list such as `Write, Edit` becomes `Write|Edit`. OpenCode and Factory have
  other names of tools, so they get their own matcher under `targets`. A warning has the names which
  OpenCode does not know.
- **Timeouts of hooks.** `@hooks` takes 100 ms to 10 minutes, and another value is changed to the
  nearest one. A hook without a timeout keeps the default of the tool: 10 minutes for Claude Code (30
  seconds for `beforeSubmitPrompt`) and for OpenCode. Cursor does not document its default. There
  the hook gets 10 seconds, and a warning names it.
- **Limits of a subagent.** PromptScript cannot write some of them, for example `tools` and
  `permission` of OpenCode, `sandbox_mode` of Codex or `readonly` of Cursor. The subagent would be able
  to do more there than before, so a new config has it in `excludeAgents` of that target. With an
  existing config the subagent is left out until you add that line.
- **Cursor.** It gets `version: full` when there are skills, subagents, servers or hooks, because the
  other versions do not write them.
- **MCP servers for a target without them.** PromptScript writes no MCP file for some targets, for
  example OpenCode. A warning names them.
- **Sections for one tool**, such as `codexcli` in the MCP, hooks and permissions files. Only what
  such a section turns off, and the permissions of `claudecode`, count.
- **Secrets of MCP servers.** A server with a literal value for a name such as `--token`, `password=`,
  `API_KEY` or `Authorization` is left out as a whole, also when the value is `true` or a number. The
  same when its command, arguments or `url` have, or can have, another secret. The warning names the
  file. Read the secret from a variable there and run the command again, or write the server into
  `@mcpServers` yourself.
- **Other values of `env` and `headers`.** When the name says nothing but the value has the form of a
  secret, for example text after `Bearer`, it is replaced by a new variable with the names of the server
  and the key, such as `${DOCS_X_ACCOUNT}`. The warning says which variable to set. It never has a name
  which a file of your project already reads.
- **Hooks and permissions with a literal secret or a webhook address.** They are not taken. For a hook
  the warning has the file and line. Read the value from a variable first. `$(command)` is no literal
  secret.
- **How a secret is found.** For a name such as `--token`, `password=` or `licenseKey` every literal value
  counts, also `true` or a number. Without such a name the command looks for the usual forms of keys and
  for long random words. A new variable never has a name which a file of your project already reads. No such check is complete, so look over `@mcpServers`, the scripts and
  `promptscript.yaml` before you commit them.
- **Files of a skill.** `.git` folders are not copied, and no files which usually hold a secret: `.env`,
  `.envrc`, `.npmrc`, `.netrc`, `.pypirc`, `.git-credentials`, `credentials.json` and key files such as
  `id_rsa` or `*.pem`. A secret in another file is copied with it. Binary files and files over 1 MB are
  copied, but `prs compile` does not write them, and the warning names them.
- **Symbolic links.** They are not followed, also not `.rulesync`, `rulesync.jsonc`,
  `.gitignore` or the `.skillignore` of a skill.
- **Checks, models, workflows, ignore files, `sources` and `outputRoots`.** They were not taken. Skills
  which rulesync has installed from `sources` are copied as they are now.
- **Rules without a heading.** The longest one can move before the others.

## Skills Which Are Already in .agents/skills

PromptScript also reads the skills in `.agents/skills`, for example those which `npx skills` has
installed. Then `prs compile` can stop for two reasons which have nothing to do with rulesync:

- `PS2000`, when the frontmatter of such a skill is not valid, for example a list in `metadata`.
- `PS1003` "traverses a symbolic link", when `.claude/skills/<name>` is a link to `.agents/skills/<name>`.

When the other tool should go on managing these skills, add `universalDir: false` to
`promptscript.yaml`. PromptScript then leaves them alone.

## Files Which rulesync Wrote

rulesync puts no mark into its instruction files. So `CLAUDE.md`, `AGENTS.md` and the files of the
other tools are compared with the rules in `.rulesync/rules/`. A file with no other text is left out. A
file with other text, your own or that of an old run, is imported and a warning names it. When it is
only an old output, delete it and run the command again.

When the project has personal rules, a file with other text can have them. Then it is not imported, also
when `features` has no `rules`, and a warning names it. A rule file behind a link counts as personal here,
because it is not read. If it has your own text for the project, use `prs import <file>`.

Some files need a look after `prs compile --force`:

- **Hooks run twice** until you remove those of rulesync. `prs compile` keeps hooks which it did not
  write in files such as `.claude/settings.json` and `.codex/hooks.json`. Also delete the plugin files
  with the name `rulesync-hooks`.
- **Hook scripts in `.rulesync/`.** Move them before you delete the folder, and change their path in
  `.promptscript/scripts/`.
- **Files which PromptScript does not write**, for example `.codex/rules/rulesync.rules`. They stay
  until you delete them.
- **`.gitignore`.** The block between `# Generated by Rulesync` and `# End of Rulesync` also hides
  files which PromptScript writes. Remove it, unless you want them ignored.
