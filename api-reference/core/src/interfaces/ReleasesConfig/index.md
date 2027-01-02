# ReleasesConfig

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: ReleasesConfig

Defined in: [core/src/types/config.ts:292](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/config.ts#L292)

Release configuration (`releases` in promptscript.yaml).

## Properties

### environments

> **environments**: [`ReleaseEnvironmentName`](https://getpromptscript.dev/api-reference/core/src/type-aliases/ReleaseEnvironmentName/index.md)[]

Defined in: [core/src/types/config.ts:301](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/core/src/types/config.ts#L301)

Environment names in promotion order, first to last.
Each name is lowercase letters, digits and hyphens, starting with a letter.

#### Example

```ts
['staging', 'prod']
```

#### Min Items

1

#### Max Items

16

#### Unique Items

true