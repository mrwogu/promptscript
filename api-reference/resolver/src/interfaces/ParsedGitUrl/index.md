# ParsedGitUrl

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ParsedGitUrl

Defined in: [resolver/src/git-url-utils.ts:18](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L18)

Parsed Git URL structure.

## Properties

### host

> **host**: `string`

Defined in: [resolver/src/git-url-utils.ts:24](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L24)

Host (e.g., github.com, gitlab.com)

***

### original

> **original**: `string`

Defined in: [resolver/src/git-url-utils.ts:20](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L20)

Full original URL

***

### owner

> **owner**: `string`

Defined in: [resolver/src/git-url-utils.ts:26](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L26)

Repository owner/organization

***

### port?

> `optional` **port?**: `number`

Defined in: [resolver/src/git-url-utils.ts:30](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L30)

Port number (if specified)

***

### protocol

> **protocol**: `"ssh"` \| `"https"` \| `"git"`

Defined in: [resolver/src/git-url-utils.ts:22](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L22)

Protocol (https, ssh, git)

***

### repo

> **repo**: `string`

Defined in: [resolver/src/git-url-utils.ts:28](https://github.com/mrwogu/promptscript/blob/297eec3905e6d0a5558164cac1fb2ae37dc27a36/packages/resolver/src/git-url-utils.ts#L28)

Repository name (without .git)