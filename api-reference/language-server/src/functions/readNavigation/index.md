# readNavigation()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: readNavigation()

> **readNavigation**(`text`, `good?`): [`Navigation`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Navigation/index.md)

Defined in: [language-server/src/navigation.ts:336](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L336)

Read which places of a text lead somewhere.

## Parameters

### text

`string`

Content of the file

### good?

[`Navigation`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Navigation/index.md)

The last text without errors. While the new text is broken, the names in its
  unchanged parts stay known.

## Returns

[`Navigation`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Navigation/index.md)