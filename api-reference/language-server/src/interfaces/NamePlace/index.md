# NamePlace

[**PromptScript API**](https://getpromptscript.dev/api-reference/index.md)

***

# Interface: NamePlace

Defined in: [language-server/src/navigation.ts:20](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L20)

A name in the text: where it is written, and what it stands for.

## Extends

- [`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md)

## Properties

### end

> `readonly` **end**: `number`

Defined in: [parser/src/ranges.ts:11](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L11)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`end`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#end)

***

### isDefinition

> `readonly` **isDefinition**: `boolean`

Defined in: [language-server/src/navigation.ts:26](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L26)

False in the target of `@extend` and `@override`.

***

### key

> `readonly` **key**: `number`

Defined in: [language-server/src/navigation.ts:22](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L22)

The same for each place of one block, field or alias.

***

### parent?

> `readonly` `optional` **parent?**: `number`

Defined in: [language-server/src/navigation.ts:24](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/language-server/src/navigation.ts#L24)

The key of the block or field around a definition.

***

### start

> `readonly` **start**: `number`

Defined in: [parser/src/ranges.ts:10](https://github.com/mrwogu/promptscript/blob/977eb120421b65faaa6b65439f2757269a1c8cfc/packages/parser/src/ranges.ts#L10)

#### Inherited from

[`OffsetRange`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md).[`start`](https://getpromptscript.dev/api-reference/parser/src/interfaces/OffsetRange/index.md#start)