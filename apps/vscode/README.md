# PromptScript for VS Code

Syntax highlighting and language support for [PromptScript](https://getpromptscript.dev/) `.prs` files.

## Features

- Syntax highlighting for all PromptScript constructs
- Embedded highlighting for fenced code inside `"""` text blocks
- Bracket matching and auto-closing for `{}`, `[]`, `()`, `""`, `''`, `{{}}`
- Code folding for `@block { }` directives
- Comment toggling with `Cmd+/` / `Ctrl+/`
- Auto-indentation inside blocks
- File icon for `.prs` files in the explorer

## While You Edit

The extension has its own copy of the PromptScript parser and validator. It checks the file as you
type, and you do not need the CLI for it.

- **Errors and warnings** with the code of the rule (`PS019`) and its suggestion. A file with syntax
  errors shows only those.
- **Errors of the project** in a workspace which you trust: an import whose file does not exist, and an
  `@extend` without a target. The extension resolves the nearest `promptscript.yaml` for it.
- **Completion** of directives with a snippet, of block names, of fields with their type and of the
  values of a fixed list, such as `risk` or `true` and `false`. Names of your own blocks and entries
  come from the open file only.
- **Go to Definition**, also with `Ctrl+click` or `Cmd+click`: the file of a local `@use` or
  `@inherit`, and the block, field, skill or alias which an `@extend` or `@override` of the same file
  names. In a trusted workspace also the file of an import from a registry or an alias, and the skills
  of a folder. **Find All References** lists these places in the open file.
- **Hover** shows the short text of a block, a directive or a known field. In a trusted workspace it
  also tells which file and line sets a value, when more than one place has it.
- **Format Document** writes the form of `prs fmt`, with the same safety check. A file with syntax
  errors is not formatted. It keeps the line endings of your file.
- **Outline** of the blocks, and of the entries of skills, agents, commands, guards and prompts.

Rules which need the whole project do not run in the editor: required guards and other policies of
`promptscript.yaml`, the lockfile, the model catalog and skills without content. A file which imports
or extends does not report a part which another file can give, such as a missing field of a hook or
an MCP server. A missing `id` or `syntax` of `@meta` is left out only with `@inherit`. The editor also
does not read the rule settings of `promptscript.yaml`. Run `prs validate --strict` before you commit.

Set `promptscript.diagnostics.enable` to `false` to turn errors and warnings off.

In a workspace which you do not trust, the extension reads only the text of the open file, and looks
whether the file of a local import is there. The path has to stay in the workspace folder, and a link
in the Git repository of the project. In a trusted workspace it also reads the files of the project,
and the copies of repositories which `prs` has put into its cache. It does not compare them with the
lockfile, and the hover of such an import says so. It starts no program of your project, does not use the network and sends no telemetry. On
vscode.dev you get the highlighting only.

## Highlighted Elements

| Element               | Example                                                  |
| --------------------- | -------------------------------------------------------- |
| Directives            | `@meta`, `@inherit`, `@use`, `@extend`                   |
| Block names           | `@identity`, `@standards`, `@restrictions`               |
| Imports               | `@org/path`, `./relative`, `domain.tld/path`             |
| Strings               | `"double"`, `'single'`, `"""triple"""`                   |
| Template variables    | `{{variable}}`                                           |
| Environment variables | `${NODE_ENV}`, `${PORT:-3000}`                           |
| Constants             | `true`, `false`, `null`                                  |
| Types                 | `string`, `number`, `boolean`, `enum(...)`, `range(...)` |
| Comments              | `# line comment`                                         |
| Fenced code           | ` ```ts ` … ` ``` ` inside a `"""` block                 |

## Learn More

- [PromptScript Documentation](https://getpromptscript.dev/)
- [Language Reference](https://getpromptscript.dev/reference/language/)
- [GitHub Repository](https://github.com/mrwogu/promptscript)
