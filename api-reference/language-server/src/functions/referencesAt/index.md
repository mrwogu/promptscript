# referencesAt()

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Function: referencesAt()

> **referencesAt**(`__namedParameters`, `offset`, `includeDeclaration`): [`NamePlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/NamePlace/index.md)[]

Defined in: [language-server/src/navigation.ts:380](https://github.com/mrwogu/promptscript/blob/22bbef648b56da560b58614c5e6880d44e5db71c/packages/language-server/src/navigation.ts#L380)

Each place of this file with the name under the cursor.

## Parameters

### \_\_namedParameters

[`Navigation`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/Navigation/index.md)

### offset

`number`

### includeDeclaration

`boolean`

## Returns

[`NamePlace`](https://getpromptscript.dev/api-reference/language-server/src/interfaces/NamePlace/index.md)[]