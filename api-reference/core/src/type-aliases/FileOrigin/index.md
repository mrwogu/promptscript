# FileOrigin

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Type Alias: FileOrigin

> **FileOrigin** = \{ `kind`: `"local"`; `path`: `string`; \} \| \{ `kind`: `"registry"`; `path`: `string`; `repository?`: [`RepositoryPlace`](https://getpromptscript.dev/api-reference/core/src/interfaces/RepositoryPlace/index.md); \} \| \{ `kind`: `"repository"`; `repository`: [`RepositoryPlace`](https://getpromptscript.dev/api-reference/core/src/interfaces/RepositoryPlace/index.md); \}

Defined in: [core/src/file-origin.ts:7](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/core/src/file-origin.ts#L7)

Where a resolved file comes from. Policies know a file by this record only, never by the
folders of the disk path.

## Union Members

### Type Literal

\{ `kind`: `"local"`; `path`: `string`; \}

A file of the project, or any file outside a registry. `path` is relative to the project

***

### Type Literal

\{ `kind`: `"registry"`; `path`: `string`; `repository?`: [`RepositoryPlace`](https://getpromptscript.dev/api-reference/core/src/interfaces/RepositoryPlace/index.md); \}

A file of the configured registry. `path` starts at the registry root

***

### Type Literal

\{ `kind`: `"repository"`; `repository`: [`RepositoryPlace`](https://getpromptscript.dev/api-reference/core/src/interfaces/RepositoryPlace/index.md); \}

A file fetched from a Git repository, or its vendored copy