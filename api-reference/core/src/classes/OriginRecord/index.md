# OriginRecord

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: OriginRecord

Defined in: [core/src/file-origin.ts:137](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L137)

The record of where each file of one resolution comes from. Every file is one of these:

- `local`: below the project, and outside every registry, cache and vendor folder. A
  registry folder which holds the project itself counts by its `@name` folders only.
- `registry`: in an `@name` folder of the configured registry.
- `repository`: in a checkout of a Git repository, with every address its content may
  come from.
- unknown: every other file. A policy reports what it cannot tell.

A record without a project is the virtual one: a relative path is local.

## Constructors

### Constructor

> **new OriginRecord**(`options?`): `OriginRecord`

Defined in: [core/src/file-origin.ts:140](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L140)

#### Parameters

##### options?

[`OriginRecordOptions`](https://getpromptscript.dev/api-reference/core/src/interfaces/OriginRecordOptions/index.md) = `{}`

#### Returns

`OriginRecord`

## Accessors

### registries

#### Get Signature

> **get** **registries**(): [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [core/src/file-origin.ts:143](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L143)

Aliases of the effective config.

##### Returns

[`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

## Methods

### addRepository()

> **addRepository**(`directory`, `urls`): `void`

Defined in: [core/src/file-origin.ts:171](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L171)

Record a repository which was fetched, or vendored, into a directory.

#### Parameters

##### directory

`string`

Root of the checkout

##### urls

readonly `string`[]

Every URL the content may come from, the one of the import first

#### Returns

`void`

***

### of()

> **of**(`file`): [`FileOrigin`](https://getpromptscript.dev/api-reference/core/src/type-aliases/FileOrigin/index.md) \| `undefined`

Defined in: [core/src/file-origin.ts:187](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L187)

Where a file comes from, or undefined when the record cannot tell.

#### Parameters

##### file

`string`

A source file as the resolved AST names it

#### Returns

[`FileOrigin`](https://getpromptscript.dev/api-reference/core/src/type-aliases/FileOrigin/index.md) \| `undefined`

***

### reads()

> **reads**(`declared`): `boolean`

Defined in: [core/src/file-origin.ts:150](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/file-origin.ts#L150)

Whether the configured registry is the given one, and nothing else can provide it.

#### Parameters

##### declared

[`DeclaredRegistry`](https://getpromptscript.dev/api-reference/core/src/type-aliases/DeclaredRegistry/index.md)

#### Returns

`boolean`