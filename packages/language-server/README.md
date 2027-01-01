# @promptscript/language-server

The language server of the VS Code extension. Private, it ships inside the VSIX.

The analysis functions take the text of one file and know nothing about an editor. Only
`local-import.ts` looks at files, with the path checks of the resolver. `server.ts`
connects them to LSP, `main.ts` is the entry of the bundle. `rules.ts` says which rules of the
validator can run on one file.
