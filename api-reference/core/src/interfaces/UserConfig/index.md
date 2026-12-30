# UserConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: UserConfig

Defined in: [core/src/types/config.ts:785](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L785)

User-level configuration stored at ~/.promptscript/config.yaml.
Provides defaults that can be overridden by project config, env vars, or CLI flags.

## Properties

### defaults?

> `optional` **defaults?**: `object`

Defined in: [core/src/types/config.ts:814](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L814)

#### targets?

> `optional` **targets?**: `string`[]

#### team?

> `optional` **team?**: `string`

***

### registries?

> `optional` **registries?**: [`RegistriesConfig`](https://getpromptscript.dev/api-reference/core/src/type-aliases/RegistriesConfig/index.md)

Defined in: [core/src/types/config.ts:808](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L808)

***

### registry?

> `optional` **registry?**: `object`

Defined in: [core/src/types/config.ts:789](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L789)

#### cache?

> `optional` **cache?**: `object`

##### cache.enabled?

> `optional` **enabled?**: `boolean`

##### cache.ttl?

> `optional` **ttl?**: `number`

#### git?

> `optional` **git?**: `object`

##### git.auth?

> `optional` **auth?**: `object`

##### git.auth.sshKeyPath?

> `optional` **sshKeyPath?**: `string`

##### git.auth.tokenEnvVar?

> `optional` **tokenEnvVar?**: `string`

##### git.auth.type

> **type**: `"token"` \| `"ssh"`

##### git.fallbackUrl?

> `optional` **fallbackUrl?**: `string`

##### git.path?

> `optional` **path?**: `string`

##### git.ref?

> `optional` **ref?**: `string`

##### git.timeout?

> `optional` **timeout?**: `number`

##### git.url

> **url**: `string`

#### url?

> `optional` **url?**: `string`

***

### telemetry?

> `optional` **telemetry?**: `boolean`

Defined in: [core/src/types/config.ts:788](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L788)

Enable anonymous aggregate usage telemetry by default

***

### trustedRegistryHosts?

> `optional` **trustedRegistryHosts?**: `string`[]

Defined in: [core/src/types/config.ts:813](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L813)

Registry hosts, such as `https://gitlab.example.com`, to which a project
config may send values of environment variables. Not read from a project.

***

### version

> **version**: `"1"`

Defined in: [core/src/types/config.ts:786](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/core/src/types/config.ts#L786)