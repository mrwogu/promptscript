# GitAuthOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: GitAuthOptions

Defined in: [resolver/src/git-registry.ts:88](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L88)

Authentication options for Git registry.

## Properties

### sshKeyPath?

> `optional` **sshKeyPath?**: `string`

Defined in: [resolver/src/git-registry.ts:96](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L96)

Path to SSH key (for SSH auth, defaults to ~/.ssh/id_rsa)

***

### token?

> `optional` **token?**: `string`

Defined in: [resolver/src/git-registry.ts:92](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L92)

Personal access token (for token auth)

***

### tokenEnvVar?

> `optional` **tokenEnvVar?**: `string`

Defined in: [resolver/src/git-registry.ts:94](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L94)

Environment variable containing the token

***

### type

> **type**: `"token"` \| `"ssh"`

Defined in: [resolver/src/git-registry.ts:90](https://github.com/mrwogu/promptscript/blob/d183d16d15b233ca5ad008aafa795f6174e73624/packages/resolver/src/git-registry.ts#L90)

Authentication type