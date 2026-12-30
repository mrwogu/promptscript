# HttpRegistryOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: HttpRegistryOptions

Defined in: [resolver/src/registry.ts:153](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L153)

Options for HttpRegistry.

## Properties

### auth?

> `optional` **auth?**: `object`

Defined in: [resolver/src/registry.ts:157](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L157)

Authentication options. Sent only over `https://`, to the host of `baseUrl`.

#### token

> **token**: `string`

Token for bearer auth, or "username:password" for basic

#### tokenSource?

> `optional` **tokenSource?**: `string`

Where the token comes from, to name it in errors. Default: `registry.auth.token`.

#### type

> **type**: `"bearer"` \| `"basic"`

Auth type: 'bearer' or 'basic'

***

### baseUrl

> **baseUrl**: `string`

Defined in: [resolver/src/registry.ts:155](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L155)

Base URL of the registry

***

### cache?

> `optional` **cache?**: `object`

Defined in: [resolver/src/registry.ts:166](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L166)

Cache settings

#### enabled

> **enabled**: `boolean`

Whether caching is enabled

#### ttl

> **ttl**: `number`

TTL in milliseconds

***

### onWarning?

> `optional` **onWarning?**: (`message`) => `void`

Defined in: [resolver/src/registry.ts:182](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L182)

Told why the token is not sent. Default: a Node warning.

#### Parameters

##### message

`string`

#### Returns

`void`

***

### retry?

> `optional` **retry?**: `object`

Defined in: [resolver/src/registry.ts:173](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L173)

Retry settings

#### initialDelay

> **initialDelay**: `number`

Initial delay in ms (doubles each retry)

#### maxRetries

> **maxRetries**: `number`

Maximum number of retries

***

### timeout?

> `optional` **timeout?**: `number`

Defined in: [resolver/src/registry.ts:180](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/registry.ts#L180)

Request timeout in ms