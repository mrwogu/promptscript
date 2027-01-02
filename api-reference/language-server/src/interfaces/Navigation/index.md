# Navigation

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: Navigation

Defined in: [language-server/src/navigation.ts:35](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L35)

Everything in one text which leads somewhere, sorted by its place.

## Properties

### complete

> `readonly` **complete**: `boolean`

Defined in: [language-server/src/navigation.ts:42](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L42)

False when the text has errors, so blocks can be missing.

***

### imports

> `readonly` **imports**: readonly [`ImportPlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/ImportPlace/index.md)[]

Defined in: [language-server/src/navigation.ts:38](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L38)

***

### keys

> `readonly` **keys**: `ReadonlyMap`\<`string`, `number`\>

Defined in: [language-server/src/navigation.ts:40](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L40)

The keys of the names, which stay the same for a broken text.

***

### names

> `readonly` **names**: readonly [`NamePlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/NamePlace/index.md)[]

Defined in: [language-server/src/navigation.ts:37](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L37)

***

### text

> `readonly` **text**: `string`

Defined in: [language-server/src/navigation.ts:36](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L36)