# RuleReading

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: RuleReading

Defined in: [language-server/src/rules.ts:13](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L13)

## Properties

### name

> **name**: `string`

Defined in: [language-server/src/rules.ts:14](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L14)

***

### runs

> **runs**: `"file"` \| `"project"`

Defined in: [language-server/src/rules.ts:16](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L16)

`file` runs on one file, `project` needs the resolved project or its config.

***

### skip?

> `optional` **skip?**: (`message`, `facts`) => `boolean`

Defined in: [language-server/src/rules.ts:18](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L18)

Findings of a `file` rule which another file could make wrong.

#### Parameters

##### message

`string`

##### facts

[`FileFacts`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/FileFacts/index.md)

#### Returns

`boolean`

***

### why?

> `optional` **why?**: `string`

Defined in: [language-server/src/rules.ts:20](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/rules.ts#L20)

Why the rule is limited or off.