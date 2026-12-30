# GitAuthError

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Class: GitAuthError

Defined in: [resolver/src/git-registry.ts:317](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L317)

Git authentication error.

## Extends

- `Error`

## Constructors

### Constructor

> **new GitAuthError**(`message`, `url`, `cause?`): `GitAuthError`

Defined in: [resolver/src/git-registry.ts:320](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L320)

#### Parameters

##### message

`string`

##### url

`string`

##### cause?

`Error`

#### Returns

`GitAuthError`

#### Overrides

`Error.constructor`

## Properties

### cause?

> `readonly` `optional` **cause?**: `Error`

Defined in: [resolver/src/git-registry.ts:318](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L318)

#### Overrides

`Error.cause`

***

### url

> `readonly` **url**: `string`

Defined in: [resolver/src/git-registry.ts:322](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L322)