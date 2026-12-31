# wrapResolveError()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: wrapResolveError()

> **wrapResolveError**(`error`, `message`, `location?`): [`ResolveError`](https://getpromptscript.dev/api-reference/core/src/classes/ResolveError/index.md)

Defined in: [core/src/errors/resolve.ts:33](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/core/src/errors/resolve.ts#L33)

A resolve error with a message of its own for an error from below. It keeps the code of that
error, its location when it has one, and the error itself as the cause. A parse error is
PS2000 here, and its own code is in the cause.

## Parameters

### error

`unknown`

### message

`string`

### location?

[`SourceLocation`](https://getpromptscript.dev/api-reference/core/src/interfaces/SourceLocation/index.md)

Used when the error has no location

## Returns

[`ResolveError`](https://getpromptscript.dev/api-reference/core/src/classes/ResolveError/index.md)