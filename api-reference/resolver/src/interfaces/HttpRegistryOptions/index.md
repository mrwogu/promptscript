# HttpRegistryOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: HttpRegistryOptions

Defined in: [resolver/src/registry.ts:154](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L154)

Options for HttpRegistry.

## Properties

### auth?

> `optional` **auth?**: `object`

Defined in: [resolver/src/registry.ts:158](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L158)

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

Defined in: [resolver/src/registry.ts:156](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L156)

Base URL of the registry

***

### cache?

> `optional` **cache?**: `object`

Defined in: [resolver/src/registry.ts:167](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L167)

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

Defined in: [resolver/src/registry.ts:183](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L183)

Told why the token is not sent. Default: a Node warning.

#### Parameters

##### message

`string`

#### Returns

`void`

***

### retry?

> `optional` **retry?**: `object`

Defined in: [resolver/src/registry.ts:174](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L174)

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

Defined in: [resolver/src/registry.ts:181](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/resolver/src/registry.ts#L181)

Request timeout in ms