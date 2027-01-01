---
title: VS Code Extension
description: Install the PromptScript extension for VS Code, see what it highlights in .prs files, and get errors, completion, navigation, formatting and an outline while you edit.
---

# VS Code Extension

The PromptScript extension adds syntax highlighting, diagnostics, completion, navigation, formatting
and an outline for `.prs` files to VS Code 1.82 or later.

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

## Diagnostics, Completion, Navigation, Format and Outline

The extension checks the file which you edit, with the parser and the validator built into it. You do
not need the CLI for this.

- **Errors and warnings** show up while you type, with the [code of the rule](../reference/diagnostics.md)
  and its suggestion. When a file has syntax errors, you see only those.
- **Errors of the project**, such as an import which is missing, see [below](#the-project-of-a-file).
- **Completion**, see [below](#completion).
- **Go to Definition, Find All References and Hover**, see [below](#navigation-and-hover).
- **Format Document** writes the form of [`prs fmt`](../reference/cli.md), with the same safety check.
  A file with syntax errors is not formatted, other errors and warnings do not stop it. When
  formatting would lose something you wrote, the file stays as it is and a message says where. The
  editor keeps your line endings, so a file with CRLF which is otherwise formatted gets no change,
  while `prs fmt --check` lists it.
- **Outline** lists the blocks, and the entries of `@skills`, `@agents`, `@commands`, `@guards` and
  `@prompts`.

To turn errors and warnings off, set `promptscript.diagnostics.enable` to `false`.

### Completion

The list opens while you type, after `@` and `.`, and with `Ctrl+Space`. It offers:

- directives and blocks, each with a short text, a link to the
  [language reference](../reference/language.md) and a snippet
- the fields of a block or of a named entry which it does not have yet, with their type. The colon is
  added when there is none
- the values of fields with a fixed list: `true` and `false`, `syntax` in `@meta`, `transport` of an
  MCP server and `risk`. Press `Ctrl+Space` behind the colon
- after `@extend` and `@override`, the block names, and behind `skills.` the entries of this block

Names of your own blocks and entries come from the open file only. Behind an alias of `@use` there are
no names, because they come from the other file. A value is offered only when none is written yet.
There is no completion of paths behind `@use` and `@inherit`, and none inside strings, `"""` texts
and comments.

The editor of the [online playground](https://getpromptscript.dev/playground/) suggests the same.

### Navigation and Hover

`F12`, `Ctrl+click` or `Cmd+click` opens:

- the file of a relative `@use` or `@inherit`, such as `./base` or `../shared/rules.md`
- the block, field, skill or alias which an `@extend` or `@override` names, when it is in the same
  file
- the file of an import from a registry or an alias, and the skills of a folder, when the
  [project of the file](#the-project-of-a-file) is known

**Find All References** lists the places of a block, field, skill or alias in the open file. When you make a syntax
error, the names and imports above your first change and below your last one stay known. This needs a
state without errors since you opened the file. In a file which is broken from the start, names can be
missing, and so are the imports below the first error or below the first text of several lines.

An import leads nowhere when it does not exist. The same is
true for a path out of the workspace folder, and for a link out of the Git repository of the project.
A file which you open without a folder can only lead to files next to it or below. This is also so in
an editor which does not tell the server its workspace folders. The extension does not follow a name
into another file.

Hover shows the short text of a block, a directive or a known field, and the type of the field.

### The Project of a File

In a workspace which you trust, the extension also resolves the project of the open files: the nearest
folder with a `promptscript.yaml`, up to the workspace folder. It starts from the entry and from the
entries of `builds`, and it uses the text in the editor, also when it is not saved. A file which no
entry reaches has no project. The results come a moment after you stop typing:

- an error for an import whose file does not exist
- a warning for an `@extend` whose target is in no file of the project
- `F12` on an import from a registry or an alias, and on a folder of skills
- in the hover of a field, [who sets its value](#who-sets-a-value)

The extension uses only what is on your computer: the registry folder of the project, vendored files
and the cache of `prs`. Run `prs install` or `prs compile` first to get a repository into the cache.
The editor does not compare such a copy with the commit in the lockfile. The hover of the import then
says **Not verified**. It says so for each file in the cache folder of `prs` and in
`.promptscript/vendor`, also when you opened a copy and look at the imports in it. The
`promptscript.yaml` of a vendored copy is not used.

It stays silent when it can not be sure. This is so for a repository which is not in the cache, and for
a file of a registry which is a Git checkout of its own or outside of the project, when it has changes
you did not save. When there is a configuration of
[the user or the system](../reference/config.md), or a variable which names a registry, it is also so for a name such as `@company`
which `promptscript.yaml` does not have. The editor does not read these, it only looks whether they
are there. When
the configuration has an `extends`, a variable of the environment, a Git registry or an entry which is
missing or outside of the workspace, the editor does not know all of it, and then it reports only a relative import which is missing. An
`@extend` is checked only when all files were found.

A project which takes too long or needs too much memory is stopped. The output of the extension says
so. It is tried again when you save a file of the project, but not before a minute is over, and each
further stop doubles this time up to 16 minutes.

### Who Sets a Value

When a field has a value in more than one place, its hover tells which one is used:

- **Set here**, with the file and line of each place which this one replaces
- **Not used here**, with the file and line which the value comes from

The hover shows places only, never the value of another file. For a file of a repository it has the path inside
of the repository, without the address.

This is only for a text, a number, `true` or `false`. Blocks, objects, lists and `"""` texts can be merged
of parts from many places. The hover says nothing when it is not sure, for example when the
history does not tell which place was replaced. There is also nothing when the project has errors, when the editor does
not know all of its configuration, or when the entries of `builds` give different answers. For the
whole history, also of merged values, use [`prs explain`](../reference/cli.md).

### What Runs Only in the CLI

These checks run only with `prs validate`:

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

The extension starts no program of your project, does not use the network and sends no telemetry. In a
workspace which you do not trust it reads no project, the rest works the same. On vscode.dev you get the highlighting only.

## Compile While You Edit

The extension does not compile. Use the CLI for it. This compiles once, then
again when a file which matches the [watch settings](../reference/config.md#watch) changes, and
prints the errors it finds:

```bash
prs compile --watch
```

When the first compile fails, the command normally ends. Fix the errors, and start it again if it
ended. A later error does not stop it.

Run `prs validate --strict` before you commit. The [CI guide](ci.md#pre-commit-hooks) has a
pre-commit hook for it.
