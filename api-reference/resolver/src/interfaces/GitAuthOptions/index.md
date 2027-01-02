# GitAuthOptions

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: GitAuthOptions

Defined in: [resolver/src/git-registry.ts:160](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-registry.ts#L160)

Authentication options for Git registry.

## Properties

### sshKeyPath?

> `optional` **sshKeyPath?**: `string`

Defined in: [resolver/src/git-registry.ts:168](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-registry.ts#L168)

Path to SSH key (for SSH auth, defaults to ~/.ssh/id_rsa)

***

### token?

> `optional` **token?**: `string`

Defined in: [resolver/src/git-registry.ts:164](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-registry.ts#L164)

Personal access token (for token auth)

***

### tokenEnvVar?

> `optional` **tokenEnvVar?**: `string`

Defined in: [resolver/src/git-registry.ts:166](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-registry.ts#L166)

Environment variable containing the token

***

### type

> **type**: `"token"` \| `"ssh"`

Defined in: [resolver/src/git-registry.ts:162](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/resolver/src/git-registry.ts#L162)

Authentication type