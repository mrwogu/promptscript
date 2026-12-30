# getCacheKey()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: getCacheKey()

> **getCacheKey**(`url`, `ref?`): `string`

Defined in: [resolver/src/git-url-utils.ts:471](https://github.com/mrwogu/promptscript/blob/b6f61931c7720016deaa297a19b7bb31028bbc96/packages/resolver/src/git-url-utils.ts#L471)

Generate a deterministic cache key for a Git URL.

## Parameters

### url

`string`

Git URL

### ref?

`string`

Optional Git ref (branch/tag/commit)

## Returns

`string`

Cache key string

## Example

```typescript
getCacheKey('https://github.com/org/repo.git', 'main');
// 'github.com-org-repo-main-abc123'
```