---
title: VS Code Extension
description: Install the PromptScript extension for VS Code, see what it highlights in .prs files, and get errors, formatting and an outline while you edit.
---

# VS Code Extension

The PromptScript extension adds syntax highlighting, diagnostics, formatting and an outline for
`.prs` files to VS Code 1.82 or later.

## Install

Open the [extension in the Marketplace](https://marketplace.visualstudio.com/items?itemName=promptscript.promptscript-language),
or install it from a terminal:

```bash
code --install-extension promptscript.promptscript-language
```

## What It Does

- Colours for blocks, imports, strings, template variables such as `{{name}}`, environment variables
  such as `${NODE_ENV}`, types and comments
- Colours for fenced code inside a `"""` text, for example TypeScript, JSON, YAML, shell, Python and
  SQL
- Bracket matching and closing of brackets and quotes
- Folding of blocks, and indentation for a new line inside a block
- Comments with `Cmd+/` or `Ctrl+/`
- An icon for `.prs` files

## Diagnostics, Format and Outline

The extension checks the file which you edit, with the parser and the validator built into it. You do
not need the CLI for this.

- **Errors and warnings** show up while you type, with the [code of the rule](../reference/diagnostics.md)
  and its suggestion. When a file has syntax errors, you see only those.
- **Format Document** writes the form of [`prs fmt`](../reference/cli.md), with the same safety check.
  A file with syntax errors is not formatted, other errors and warnings do not stop it. When
  formatting would lose something you wrote, the file stays as it is and a message says where. The
  editor keeps your line endings, so a file with CRLF which is otherwise formatted gets no change,
  while `prs fmt --check` lists it.
- **Outline** lists the blocks, and the entries of `@skills`, `@agents`, `@commands`, `@guards` and
  `@prompts`.

To turn errors and warnings off, set `promptscript.diagnostics.enable` to `false`.

### What Runs Only in the CLI

The editor reads one file. It does not follow `@inherit` and `@use`, and it does not read
`promptscript.yaml` or the lockfile. So these checks run only with `prs validate`:

- required guards, policies, governance values and import exclusions of `promptscript.yaml`
- hashes of registry references in the lockfile, and the content of reference files
- everything which depends on the model catalog of the project: unknown, retired and floating models,
  and sampling parameters which a model rejects
- skills without content

A file with `@inherit`, `@use` or `@extend` can get a part from the other file. There the editor
leaves out the findings about a part which is not there, such as a required field of a hook or an MCP
server, the options of an enum, an empty block or a template variable which the file does not bind.
A wrong value which stands in the file is still reported, and so is an empty `onlyFor`. An unknown
target name in `onlyFor` is the exception: `promptscript.yaml` can add targets, so only
`prs validate` reports it. A missing
`id` or `syntax` of `@meta` is left out only with `@inherit`. A missing `id` is also left out in a
file without `@meta` which is not `project.prs`.

A finding which depends on a parameter of `params` in `@meta` is left out too, because the value
comes from the file which inherits or imports the template. The editor uses the default severity of each rule, also when `promptscript.yaml` changes it.

The extension starts no program of your project, does not use the network and sends no telemetry. It
works the same in a folder which you do not trust. On vscode.dev you get the highlighting only.

## Compile While You Edit

The extension has no completion and does not compile. Use the CLI for it. This compiles once, then
again when a file which matches the [watch settings](../reference/config.md#watch) changes, and
prints the errors it finds:

```bash
prs compile --watch
```

When the first compile fails, the command normally ends. Fix the errors, and start it again if it
ended. A later error does not stop it.

Run `prs validate --strict` before you commit. The [CI guide](ci.md#pre-commit-hooks) has a
pre-commit hook for it.

The editor of the [online playground](https://getpromptscript.dev/playground/) completes the names of
blocks.
