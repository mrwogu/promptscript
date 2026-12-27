---
title: VS Code Extension
description: Install the PromptScript extension for VS Code, see what it highlights in .prs files, and check and compile your files while you edit.
---

# VS Code Extension

The PromptScript extension adds syntax highlighting for `.prs` files to VS Code 1.75 or later.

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

## Check and Compile While You Edit

The extension does not check your files, and it has no completion. Use the CLI next to it. This
compiles once, then again when a file which matches the [watch settings](../reference/config.md#watch)
changes, and prints the errors it finds:

```bash
prs compile --watch
```

When the first compile fails, the command normally ends. Fix the errors, and start it again if it
ended. A later error does not stop it.

Run `prs validate --strict` before you commit. The [CI guide](ci.md#pre-commit-hooks) has a
pre-commit hook for it.

The editor of the [online playground](https://getpromptscript.dev/playground/) completes the names of
blocks.
