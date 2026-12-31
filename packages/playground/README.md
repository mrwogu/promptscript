# @promptscript/playground

> **Internal package** - Part of the [PromptScript](https://github.com/mrwogu/promptscript) monorepo.

Web-based playground for writing and previewing PromptScript in the browser.

## Status

This is a **private** internal package. It is not published to npm.

## Purpose

An interactive editor that lets users write `.prs` code and see compiled output in real time, directly in the browser.

## Architecture

```
+-------------------+     +----------------------+
|  Monaco Editor    | --> |  browser-compiler    |
|  (.prs input)     |     |  (parse + format)    |
+-------------------+     +----------+-----------+
                                     |
                          +----------v-----------+
                          |  Formatted output    |
                          |  (preview panel)     |
                          +-----------------------+
```

## Targets

GitHub, Claude, Cursor and Antigravity are on by default. Turn other coding targets on in the
configuration panel. The `bundle` and `prompt-text` targets are opt-in too: turn them on there or
load the Support Refund Reply example.

Prompt targets compile in a separate pass without environment variables. A `${VAR}` in a prompt
stays text in the bundle, the same as with the CLI. Coding targets still get your variables.

## Files

Each file has its own editor model, so undo stays inside the file, and the extension picks the
language. The file tree shows when there is more than one file. Rename and delete a file there,
a deleted file has an Undo button. On a connected `prs serve` the change goes to disk, and delete
asks first. A shared link opens and compiles its entry file.

Changes of a file reach `prs serve` in the order in which you make them, also after `Disconnect`. A
text which you saved and which did not reach the disk then keeps its unsaved mark. The browser keeps
it too and offers it at the next connection. Only when the browser cannot store it, the page asks
before it replaces the text or closes. When a change fails, a message says what is on the disk.

`?server=` and the connect field take a host name or an IP address with an optional port, such as
`localhost:3000` or `[::1]:3000`. The page sends nothing to any other value.

## Imports

The browser loads only the `.prs` files of the project and the bundled `@core` files. For an
import from Git or a registry, or of a Markdown file, the error says so and names the line. Use
the CLI for such a project.

## Links and Local Copy

The state is in the fragment of the address (`#s=`), so it is not sent to the server and a large
project does not hit the limit of the server. Links with `?s=`, as the badges in the docs, keep
working. `?e=<id>` opens a gallery example, for example `?e=skill-composition`, and `f=<target>`
selects the output tab. The page says when an example id is unknown, when a link cannot be read,
and which settings of a link it ignored.

A link holds the files, the output tab, the config and the environment variables. Share
warns when variables are in it, or when it is very long.

The browser keeps one copy of the last edited state in `localStorage`. It comes back when you open
the playground without a link, or reload before the address caught up. Opening a link does not
replace the copy, editing it does.

The files of a `prs serve` project, and variables you set for them, go neither into the address nor
into the copy, also after `Disconnect`. Edits after `Disconnect` are only in the page, so the browser
asks before it closes. Text which you typed and did not save to the disk before a connection ended
stays in this browser until you save it or discard it.

A link, an example and another server start from the default settings, so variables of the project
before them do not get into the next link.

Your project is what you type into the page the playground starts with, or into your restored
project. The browser keeps it in a place of its own, which examples and links do not write to, and a
bar offers to go back to it, with all files and settings. Text which you type into an example or a
shared link is kept apart, one at a time. Before another one would drop it, the page asks. With a
yes its local copy goes too. `Env` variables are not part of these two copies, so going back does
not bring them. The bar can also delete the copy which it offers. With two tabs the last one which
writes wins.

A link which cannot be read, or whose question you answer with no, changes nothing. Before a connect
replaces text which only the page has, it asks.

## Completion

Type `@` to get the directives. Inside a block with known fields you also get the field names, and
after `@extend` or `@override` the block names. Text, comments, values and import paths get nothing.
The snippets and fields come from `EDITOR_CATALOGUE` of core, and the place of the cursor from
`getCompletionContext` of the parser. A new block needs an entry before core typechecks, and a spec
compiles each snippet.

## Page Meta

The agent count in `index.html` comes from the target catalog at build time. The deploy workflow
adds `noindex` to the copy under `/playground-dev/`.

## Tech Stack

- [React](https://react.dev/) 19
- [Monaco Editor](https://microsoft.github.io/monaco-editor/) for code editing
- [Zustand](https://github.com/pmndrs/zustand) for state management
- [Tailwind CSS](https://tailwindcss.com/) v4 for styling
- [Vite](https://vite.dev/) for build tooling
- `@promptscript/browser-compiler` for in-browser compilation

## Development

```bash
pnpm nx dev playground    # Start dev server
pnpm nx build playground  # Production build
```

## License

MIT
