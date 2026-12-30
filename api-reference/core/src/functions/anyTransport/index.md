# anyTransport()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: anyTransport()

> **anyTransport**(`address`): `string`

Defined in: [core/src/file-origin.ts:84](https://github.com/mrwogu/promptscript/blob/5ec3ef27ec406a404320e77ede5a5959297b4efc/packages/core/src/file-origin.ts#L84)

An address without its transport, so `http://` and `git://` find what HTTPS and SSH fetch.
For what a policy protects only: it accepts no other transport.

## Parameters

### address

`string`

## Returns

`string`