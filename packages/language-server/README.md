# @promptscript/language-server

The language server of the VS Code extension. Private, it ships inside the VSIX.

The analysis functions take the text of one file and know nothing about an editor.
`local-import.ts` looks at files, with the path checks of the resolver. `server.ts`
connects them to LSP, `main.ts` is the entry of the bundle. `rules.ts` says which rules of the
validator can run on one file.

Projects are resolved in a worker thread, so the server keeps answering:

- `project-provider.ts` runs in the server. It sends the open texts and keeps the newest result, only
  in a workspace which the user trusts.
- `repository-copy.ts` says which files are in a copy of a repository, so nobody verified them.
- `machine-config.ts` finds the cache folder of `prs` for the worker, which has no environment.
- `file-changes.ts` says which changed files matter, `stopped-projects.ts` when a stopped project may
  run again.
- `worker-host.ts` runs one job at a time and stops a worker which takes too long.
- `project-worker.ts` is the entry of the worker. `project-place.ts` finds the project of a file,
  `project-settings.ts` reads its `promptscript.yaml`, `resolve-project.ts` resolves the entries and
  `open-file-result.ts` says what this means for an open file. `who-set.ts` finds the place which
  sets a value, and never sends the value.
